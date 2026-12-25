/// <reference lib="dom" />
/**
 * `@lambforge/sdk/sign-in`: sign people in with your project's page on
 * auth.lambforge.com (Lambforge plan 89). OpenID Connect (code +
 * PKCE) with what every browser has, and rxjs.
 *
 *   import { lambforgeSignIn } from '@lambforge/sdk/sign-in';
 *   const auth = lambforgeSignIn({ issuer, clientId }); // Project -> Auth -> Settings
 *   auth.person().subscribe((p) => p?.email);            // who is signed in, live
 *   auth.signIn().subscribe();                           // opens the page
 *   auth.token().subscribe((token) => fetch('/api', { headers: { authorization: `Bearer ${token}` } }));
 *   auth.signOut().subscribe();
 *
 * `person()` (or `start()`) also finishes the sign-in when the page sends the
 * person back. The issuer and the client id are public values.
 */
import { BehaviorSubject, defer, EMPTY, fromEvent, lastValueFrom, merge, Observable, of, ReplaySubject, throwError } from 'rxjs';
import { catchError, distinctUntilChanged, filter, ignoreElements, map, share, switchMap, tap } from 'rxjs/operators';

import { signInIssuerOf } from './constants';

export interface SignInSettings {
  /** `https://auth.lambforge.com/p/<project id>` */
  issuer: string;
  /** `lfacl_...` */
  clientId: string;
  /** Where the page returns to: registered in Project -> Auth -> Settings,
      letter for letter. Default `<your site>/callback`. */
  redirectUri?: string;
  /** `device` (default): signed in until sign-out, in every tab. `tab`:
      until the tab is closed. */
  remember?: 'device' | 'tab';
  /** Several people signed in in one browser: each slot is a sign-in of its
      own (`auth-2`...). Default: one. */
  slot?: string;
}

export interface SignedInPerson {
  /** The same id as in Project -> Auth -> Users. */
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  /** `google.com`, `password` */
  provider?: string;
  /** Two steps were used for this sign-in. */
  secondFactor: boolean;
  /** When the account was made (ms), if the page says so. */
  createdAt?: number;
}

/**
 * - `not-this-sign-in`: the answer does not belong to a sign-in started in
 *   this browser (an old link, or somebody else's): start again;
 * - `expired`: it took too long, or the page was reloaded: start again;
 * - `refused`: the page refused the request - `message` says why;
 * - `unavailable`: no connection, try later (the person stays signed in).
 */
export type SignInProblem = 'not-this-sign-in' | 'expired' | 'refused' | 'unavailable';

/** `problem` to switch on. Never contains a token. */
export class SignInError extends Error {
  constructor(
    readonly problem: SignInProblem,
    message: string,
  ) {
    super(message);
    this.name = 'SignInError';
  }
}

interface Session {
  accessToken: string;
  refreshToken: string;
  /** ms, by this device's clock */
  expiresAt: number;
  person: SignedInPerson;
}

/**
 * Kept in this browser while the person is on the page. localStorage and not
 * the tab's: when the site is installed as an app, a phone opens the way back
 * in the app's window, also for a sign-in that began in a browser tab.
 */
interface Started {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
  /** ms, by this device's clock */
  at: number;
}

interface TokenAnswer {
  status: number;
  body: {
    error?: string;
    error_description?: string;
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
  };
}

const TICKET_GRANT = 'urn:lambforge:params:oauth:grant-type:ticket';

/** Renew this long before the token ends. */
const EARLY_MS = 60_000;

/** A sign-in nobody finished is forgotten after this long. */
const STARTED_TTL_MS = 60 * 60_000;
/** Sign-ins on their way at once, one per tab. */
const STARTED_MAX = 10;

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const random = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** The signature is not checked here: the token came straight from the issuer
    over https (OpenID Connect Core 3.1.3.7). Your server checks it. */
const claimsOf = (jwt: string): Record<string, unknown> =>
  JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob((jwt.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
    ),
  );

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

const personOf = (c: Record<string, unknown>): SignedInPerson => ({
  uid: String(c['sub']),
  email: text(c['email']),
  emailVerified: c['email_verified'] === true,
  name: text(c['name']),
  picture: text(c['picture']),
  provider: text(c['idp']),
  secondFactor: Array.isArray(c['amr']) && c['amr'].includes('mfa'),
  ...(Number(c['account_created_at']) ? { createdAt: Number(c['account_created_at']) * 1000 } : {}),
});

const parsed = <T>(json: string | null): T | null => {
  try {
    return json ? (JSON.parse(json) as T) : null;
  } catch {
    return null;
  }
};

const samePlace = (a: URL, b: URL): boolean =>
  a.origin === b.origin && a.pathname.replace(/\/+$/, '') === b.pathname.replace(/\/+$/, '');

export class LambforgeSignIn {
  private readonly issuer: string;
  private readonly key: string;
  private readonly session$ = new BehaviorSubject<Session | null>(null);
  private started$?: Observable<SignedInPerson | null>;

  constructor(private readonly settings: SignInSettings) {
    this.issuer = signInIssuerOf(settings?.issuer, settings?.clientId);
    if (!settings.clientId) {
      throw new Error('Lambforge sign-in: clientId is missing - copy it from Project -> Auth -> Settings');
    }
    this.key = `lambforge-sign-in:${settings.clientId}${settings.slot ? `:${settings.slot}` : ''}`;
  }

  /**
   * Opens the sign-in page. `returnTo` = the address of YOUR site to show
   * afterwards (default: the current one). The browser leaves this page.
   * `twoSteps`: a code from an authenticator app as well; the page helps a
   * person who has none to add it (AI connections need such a sign-in).
   * `email`: filled in for them. For Lambforge's own apps, where one sign-in
   * serves all: `choose` always asks which account, `again` asks for the
   * password although they are signed in, `confirm` is "confirm it is you":
   * two steps made now, but who is signed in in this browser types only the
   * code (your server still checks how old the sign-in is).
   */
  signIn(
    options: {
      returnTo?: string;
      twoSteps?: boolean;
      email?: string;
      choose?: boolean;
      again?: boolean;
      confirm?: boolean;
    } = {},
  ): Observable<never> {
    return defer(() => {
      const back = new URL(options.returnTo ?? location.href, location.href);
      const started: Started = {
        state: random(),
        nonce: random(),
        verifier: random(),
        // only an address of this site: never a redirect to elsewhere
        returnTo: back.origin === location.origin ? back.href : location.origin,
        at: Date.now(),
      };
      this.keepStarted([...this.allStarted(), started].slice(-STARTED_MAX));
      return defer(() => crypto.subtle.digest('SHA-256', new TextEncoder().encode(started.verifier))).pipe(
        tap((hash) =>
          location.assign(
            `${this.issuer}/authorize?${new URLSearchParams({
              response_type: 'code',
              client_id: this.settings.clientId,
              redirect_uri: this.redirectUri(),
              scope: 'openid profile email',
              state: started.state,
              nonce: started.nonce,
              code_challenge: base64url(new Uint8Array(hash)),
              code_challenge_method: 'S256',
              ...(options.twoSteps || options.confirm ? { acr_values: 'mfa' } : {}),
              ...(options.confirm ? { max_age: '0' } : {}),
              ...(options.email ? { login_hint: options.email } : {}),
              ...(options.again ? { prompt: 'login' } : options.choose ? { prompt: 'select_account' } : {}),
            })}`,
          ),
        ),
        ignoreElements(),
      );
    });
  }

  /**
   * Finishes a sign-in when the page has just sent the person back, else
   * finds who is signed in already. Runs once however often it is called;
   * errors with a `SignInError` when the sign-in did not work.
   */
  start(): Observable<SignedInPerson | null> {
    return (this.started$ ??= defer(() => {
      if (typeof window === 'undefined') return of(null);
      const here = new URL(location.href);
      const answered = here.searchParams.has('state') && (here.searchParams.has('code') || here.searchParams.has('error'));
      if (answered && samePlace(here, new URL(this.redirectUri()))) return this.finish(here);
      this.session$.next(this.stored());
      return of(this.session$.value?.person ?? null);
    }).pipe(
      // an error too is the same for everybody who asks, however late:
      // `person()` may have asked first, and the code works once
      share({
        connector: () => new ReplaySubject(1),
        resetOnError: false,
        resetOnComplete: false,
        resetOnRefCountZero: false,
      }),
    ));
  }

  /**
   * Signs in with what YOUR server got from `lf.auth.signInToken(uid)`: a
   * one-time code of a teacher, an account your server has just made. No page
   * is opened. It works once, for five minutes, and never counts as two steps.
   * Whoever was signed in here is replaced.
   */
  signInWithToken(ticket: string): Observable<SignedInPerson> {
    return this.post('token', { grant_type: TICKET_GRANT, ticket }).pipe(
      map((a) => this.sessionOf(a)),
      tap((s) => this.keep(s)),
      map((s) => s.person),
    );
  }

  /**
   * Lambforge's own apps: finishes "Sign in with your phone" after the phone
   * approved it, with what `deviceLoginStart(ticket: true)` answered. Once,
   * while the QR is good; one step, whatever the phone's sign-in had.
   */
  signInWithDevice(request: { requestId: string; secret: string }): Observable<SignedInPerson> {
    return this.signInWithToken(`lfqr_${request.requestId}.${request.secret}`);
  }

  /**
   * Asks for new tokens now: after the person confirmed their e-mail or
   * changed their name, `person()` and the token say so at once.
   */
  refresh(): Observable<SignedInPerson | null> {
    return this.start().pipe(
      catchError(() => of(null)),
      switchMap(() => this.renew(true)),
      map(() => this.stored()?.person ?? null),
    );
  }

  /** Who is signed in (null = nobody), live, also when another tab signs in
      or out. Never errors: `start()` says why a sign-in did not work. */
  person(): Observable<SignedInPerson | null> {
    return this.start().pipe(
      catchError(() => of(null)),
      switchMap(() => merge(this.session$, this.otherTabs())),
      map((s) => s?.person ?? null),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    );
  }

  /** The access token for your API, renewed when needed (null = signed out). */
  token(): Observable<string | null> {
    return this.start().pipe(
      catchError(() => of(null)),
      switchMap(() => {
        const s = this.stored();
        if (!s) {
          if (this.session$.value) this.session$.next(null);
          return of(null);
        }
        return this.isFresh(s) ? of(s.accessToken) : this.renew();
      }),
    );
  }

  /** Ends this sign-in here and at Lambforge. */
  signOut(): Observable<void> {
    return defer(() => {
      const s = this.stored();
      this.keep(null);
      return s
        ? this.post('revoke', { token: s.refreshToken }).pipe(
            // signed out here either way; the session ends by itself later
            catchError(() => of(null)),
          )
        : of(null);
    }).pipe(map(() => undefined));
  }

  /* ------------------------------------------------------------ inside */

  private redirectUri(): string {
    return this.settings.redirectUri ?? `${location.origin}/callback`;
  }

  private store(): Storage {
    return this.settings.remember === 'tab' ? sessionStorage : localStorage;
  }

  private stored(): Session | null {
    const s = parsed<Session>(this.store().getItem(this.key));
    return s?.refreshToken && s.person?.uid ? s : null;
  }

  private keep(s: Session | null): void {
    if (s) this.store().setItem(this.key, JSON.stringify(s));
    else this.store().removeItem(this.key);
    this.session$.next(s);
  }

  private isFresh(s: Session): boolean {
    return s.expiresAt - Date.now() > EARLY_MS;
  }

  private otherTabs(): Observable<Session | null> {
    return this.settings.remember === 'tab'
      ? EMPTY
      : fromEvent<StorageEvent>(window, 'storage').pipe(
          // key null = the whole storage was cleared
          filter((e) => e.key === this.key || e.key === null),
          map(() => this.stored()),
          tap((s) => this.session$.next(s)),
        );
  }

  private allStarted(): Started[] {
    const all = parsed<Started[]>(localStorage.getItem(this.key + ':started'));
    return Array.isArray(all) ? all.filter((s) => Date.now() - s.at < STARTED_TTL_MS) : [];
  }

  private keepStarted(all: Started[]): void {
    if (all.length) localStorage.setItem(this.key + ':started', JSON.stringify(all));
    else localStorage.removeItem(this.key + ':started');
  }

  /** The sign-in this answer is for. Answers once. */
  private takeStarted(state: string | null): Started | undefined {
    const all = this.allStarted();
    this.keepStarted(all.filter((s) => s.state !== state));
    return all.find((s) => s.state === state);
  }

  private finish(here: URL): Observable<SignedInPerson | null> {
    const q = here.searchParams;
    const started = this.takeStarted(q.get('state'));
    // the code leaves the address bar and the history at once
    const clean = new URL(this.redirectUri());
    history.replaceState(null, '', clean.pathname + clean.search);
    this.session$.next(this.stored());
    if (!started || q.get('iss') !== this.issuer) {
      return throwError(() => new SignInError('not-this-sign-in', 'This answer is not for a sign-in started here'));
    }
    if (q.has('error')) {
      return throwError(() => new SignInError('refused', q.get('error_description') || String(q.get('error'))));
    }
    return this.post('token', {
      grant_type: 'authorization_code',
      code: String(q.get('code')),
      redirect_uri: this.redirectUri(),
      code_verifier: started.verifier,
    }).pipe(
      map((a) => this.sessionOf(a, started.nonce)),
      tap((s) => {
        this.keep(s);
        this.goBack(started.returnTo, clean);
      }),
      map((s) => s.person),
    );
  }

  /** To the page the person signed in from. */
  private goBack(returnTo: string, clean: URL): void {
    const to = new URL(returnTo);
    if (samePlace(to, clean)) history.replaceState(null, '', to.pathname + to.search + to.hash);
    else location.replace(to.href);
  }

  /** One tab renews at a time; the others take what it stored. */
  private renew(now = false): Observable<string | null> {
    const once = (): Observable<string | null> =>
      defer(() => {
        const s = this.stored();
        if (!s) return of(null);
        if (!now && this.isFresh(s)) return of(s.accessToken);
        return this.post('token', { grant_type: 'refresh_token', refresh_token: s.refreshToken }).pipe(
          map((a) => this.sessionOf(a)),
          map((next) => {
            // signed out while the answer was on its way: stay signed out
            if (this.stored()?.refreshToken !== s.refreshToken) return this.stored()?.accessToken ?? null;
            this.keep(next);
            return next.accessToken;
          }),
          catchError((e) => {
            if ((e as SignInError).problem !== 'expired') return throwError(() => e);
            // turned off, removed, a new password, or idle for too long
            if (this.stored()?.refreshToken === s.refreshToken) this.keep(null);
            return of(null);
          }),
        );
      });
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    return locks
      ? defer(() => locks.request(this.key, () => toPromise(once())) as unknown as Promise<string | null>)
      : once();
  }

  private sessionOf({ status, body }: TokenAnswer, nonce?: string): Session {
    if (body.error === 'invalid_grant') {
      throw new SignInError('expired', body.error_description || 'The sign-in has ended');
    }
    if (status === 429 || status >= 500) {
      throw new SignInError('unavailable', `Sign-in is not available now (${status})`);
    }
    if (status !== 200 || !body.id_token || !body.access_token || !body.refresh_token) {
      throw new SignInError('refused', body.error_description || body.error || `Sign-in refused (${status})`);
    }
    const c = claimsOf(body.id_token);
    if (
      c['iss'] !== this.issuer ||
      c['aud'] !== this.settings.clientId ||
      !c['sub'] ||
      (nonce !== undefined && c['nonce'] !== nonce)
    ) {
      throw new SignInError('not-this-sign-in', 'The token is not for this app');
    }
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: Date.now() + Number(body.expires_in ?? 0) * 1000,
      person: personOf(c),
    };
  }

  private post(op: 'token' | 'revoke', params: Record<string, string>): Observable<TokenAnswer> {
    return defer(() =>
      fetch(`${this.issuer}/${op}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: this.settings.clientId, ...params }).toString(),
        credentials: 'omit',
      }),
    ).pipe(
      switchMap((res) =>
        defer(() => res.text()).pipe(map((t) => ({ status: res.status, body: parsed<TokenAnswer['body']>(t) ?? {} }))),
      ),
      catchError(() => throwError(() => new SignInError('unavailable', 'No connection to the sign-in service'))),
    );
  }
}

/** The Web Locks API takes a Promise; this is its only use. */
const toPromise = <T>(source: Observable<T>): Promise<T> => lastValueFrom(source);

/** `const auth = lambforgeSignIn({ issuer, clientId })` - make one per app. */
export const lambforgeSignIn = (settings: SignInSettings): LambforgeSignIn => new LambforgeSignIn(settings);
