/**
 * `@lambforge/sdk/auth-firebase`: Lambforge Auth in the browser in one line,
 * on the official `firebase` package (a peer dependency: `npm install
 * firebase`).
 *
 *   import { lambforgeAuth, signInWithGoogle, idToken } from '@lambforge/sdk/auth-firebase';
 *   const auth = lambforgeAuth({ tenantId: 'myapp-x7k2q' }); // the JSON of Project -> Auth
 *   signInWithGoogle(auth).subscribe();
 *   idToken(auth).subscribe((token) => fetch('/api', { headers: { authorization: `Bearer ${token}` } }));
 *
 * Its own Firebase app (named `lambforge-auth`), so an app that already
 * uses Firebase for something else keeps it.
 */
import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  User,
  UserCredential,
} from 'firebase/auth';
import { defer, from, Observable, of } from 'rxjs';
import { map, switchMap, take } from 'rxjs/operators';

import { LambforgeAuthSettings } from './constants';
import { lambforgeWebConfig } from './auth-web';

export type { LambforgeAuthSettings };

const APP_NAME = 'lambforge-auth';
const modes = new WeakMap<Auth, 'popup' | 'redirect'>();

/** The project's Firebase Auth, tenant set. Same settings -> same instance. */
export function lambforgeAuth(settings: LambforgeAuthSettings | string): Auth {
  const config = lambforgeWebConfig(settings);
  const name = `${APP_NAME}-${config.tenantId}`;
  const app: FirebaseApp = getApps().find((a) => a.name === name) ?? initializeApp(config.firebase, name);
  const auth = getAuth(app);
  auth.tenantId = config.tenantId;
  modes.set(auth, config.signIn);
  return auth;
}

/** Google sign-in (popup or redirect, as the settings say). */
export const signInWithGoogle = (auth: Auth): Observable<UserCredential | null> =>
  defer(() =>
    modes.get(auth) === 'redirect'
      ? signInWithRedirect(auth, new GoogleAuthProvider()).then(() => null)
      : signInWithPopup(auth, new GoogleAuthProvider()),
  );

export const signInWithPassword = (auth: Auth, email: string, password: string): Observable<UserCredential> =>
  defer(() => signInWithEmailAndPassword(auth, email, password));

/** A token your server made with `lf.auth.customToken(uid)`. */
export const signInWithToken = (auth: Auth, token: string): Observable<UserCredential> =>
  defer(() => signInWithCustomToken(auth, token));

export const signOut = (auth: Auth): Observable<void> => defer(() => firebaseSignOut(auth));

/** The signed-in person (null = signed out), live. */
export const person = (auth: Auth): Observable<User | null> =>
  new Observable<User | null>((subscriber) => onIdTokenChanged(auth, (u) => subscriber.next(u)));

/** The current ID token for your API (null = signed out); refreshed by Firebase. */
export const idToken = (auth: Auth): Observable<string | null> =>
  person(auth).pipe(
    take(1),
    switchMap((u) => (u ? from(u.getIdToken()) : of(null))),
    map((t) => t ?? null),
  );
