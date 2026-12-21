/**
 * Lambforge Auth from your server: your project's own people, with ONE
 * project API key (`lfk_...`) holding the scope `auth:users`. No Google or
 * Firebase credential in your app - the project's tenant is known to
 * Lambforge, never passed in. Every method returns a cold Observable.
 *
 *   const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_API_KEY });
 *   lf.auth.createUser({ email, password, displayName })      // -> AuthUser
 *   lf.auth.customToken(uid, { role: 'student' })             // -> { token, tenantId }
 *
 * A custom token signs in with `signInWithCustomToken` on an auth whose
 * `tenantId` is the returned tenantId (valid 1 hour).
 */
import { Observable } from 'rxjs';

import { given, LambforgeClient } from './client';
import { AUTH_USER_DOCS } from './documents';

export interface AuthStatus {
  projectId: string;
  /** the plan includes Lambforge Auth */
  allowed: boolean;
  enabled: boolean;
  /** use it as FIREBASE_TENANT_ID / auth.tenantId */
  tenantId: string | null;
  adopted: boolean;
}

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  disabled: boolean;
  emailVerified: boolean;
  /** e.g. `password`, `google.com` */
  providers: string[];
  createdAt: string | null;
  lastSignInAt: string | null;
  /** a second factor is enrolled */
  mfa: boolean;
}

export interface AuthUserPage {
  users: AuthUser[];
  /** pass to `list()` for the next 100; null at the end */
  nextPageToken: string | null;
}

export interface NewAuthUser {
  email: string;
  /** 8-128 characters */
  password: string;
  displayName?: string;
  /** your own id (1-128 of A-Z a-z 0-9 - _); default: generated */
  uid?: string;
}

export interface AuthCustomToken {
  token: string;
  tenantId: string;
}

const UID = /^[A-Za-z0-9_-]{1,128}$/;

export class AuthUsersApi {
  constructor(private readonly client: LambforgeClient) {}

  /** Is Lambforge Auth on for the project, and its tenant id. */
  status(): Observable<AuthStatus> {
    return this.client.project$(AUTH_USER_DOCS.status, {}, 'projectAuth');
  }

  /** The project's people, 100 per page. */
  list(pageToken?: string): Observable<AuthUserPage> {
    return this.client.project$(AUTH_USER_DOCS.list, given({ pageToken }), 'projectAuthUsers');
  }

  /** A new person who signs in with e-mail + password. */
  createUser(user: NewAuthUser): Observable<AuthUser> {
    if (!user?.email || !user?.password) {
      return this.client.refuse('auth.createUser: email and password are required');
    }
    if (user.uid !== undefined && !UID.test(user.uid)) {
      return this.client.refuse('auth.createUser: uid must be 1-128 of A-Z a-z 0-9 - _');
    }
    return this.client.project$(
      AUTH_USER_DOCS.create,
      given({
        email: user.email,
        password: user.password,
        displayName: user.displayName,
        uid: user.uid,
      }),
      'createProjectAuthUser',
    );
  }

  /**
   * A sign-in token for `uid` (created on first sign-in if new) with your
   * own claims (no reserved names, at most 900 bytes as JSON).
   */
  customToken(uid: string, claims?: Record<string, unknown>): Observable<AuthCustomToken> {
    if (!UID.test(String(uid ?? ''))) {
      return this.client.refuse('auth.customToken: uid must be 1-128 of A-Z a-z 0-9 - _');
    }
    return this.client.project$(
      AUTH_USER_DOCS.customToken,
      given({ uid, claims }),
      'createProjectAuthCustomToken',
    );
  }

  /** Disable (also ends the person's sessions) or enable a person. */
  setDisabled(uid: string, disabled: boolean): Observable<AuthUser> {
    return this.client.project$(
      AUTH_USER_DOCS.setDisabled,
      { uid, disabled: !!disabled },
      'setProjectAuthUserDisabled',
    );
  }

  /** Delete a person for good. */
  delete(uid: string): Observable<boolean> {
    return this.client.project$(AUTH_USER_DOCS.remove, { uid }, 'deleteProjectAuthUser');
  }
}
