/**
 * `@lambforge/sdk/auth-helpers`: Firebase's sign-in helper pages served by
 * YOUR site under /__/auth/ (Firebase "option 3: self-host the helper
 * code"), so `authDomain` can be your own host: Google's popup / redirect
 * stays same-site and Google says "continue to <your host>".
 *
 * Fetched at BUILD time from https://<project>.firebaseapp.com, so they never
 * go stale. CLI: `lambforge-auth-helpers <dist>` (env
 * `FIREBASE_AUTH_HELPER_PROJECT`, default the Lambforge accounts project).
 *
 * The two pages are written as `<name>/index.html`: Lambforge's static host
 * (nginx) types files by extension, an extensionless `handler` would be
 * octet-stream, a directory index is text/html. Their scripts are relative
 * (`handler.js`), so they are made absolute - `/__/auth/handler/` (nginx's
 * trailing-slash 301) loads them too.
 */
import { defer, from, Observable, throwError } from 'rxjs';
import { concatMap, map, reduce, switchMap } from 'rxjs/operators';

import { LAMBFORGE_ACCOUNTS_PROJECT } from './constants';

/** [path on firebaseapp.com, file written under dist] */
/** only the keys with a value: an unset env var must not erase a default */
const definedOnly = (o?: object | null): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));

export const AUTH_HELPER_FILES: ReadonlyArray<readonly [string, string]> = [
  ['__/auth/handler', '__/auth/handler/index.html'],
  ['__/auth/handler.js', '__/auth/handler.js'],
  ['__/auth/experiments.js', '__/auth/experiments.js'],
  ['__/auth/iframe', '__/auth/iframe/index.html'],
  ['__/auth/iframe.js', '__/auth/iframe.js'],
];

export const AUTH_INIT_FILE = '__/firebase/init.json';

/** `src="x.js"` -> `src="/__/auth/x.js"` in a helper page. */
export const absoluteScripts = (html: string): string =>
  html.replace(/src="([a-z.]+\.js)"/g, 'src="/__/auth/$1"');

export interface AuthHelpersOptions {
  /** Where the helpers come from; default the Lambforge accounts project. */
  project?: string;
  /** Written as /__/firebase/init.json when the project has none. */
  webConfig?: { apiKey?: string; authDomain?: string; projectId?: string; appId?: string };
  fetch?: typeof fetch;
  /** Default node:fs writer; tests pass their own. */
  write?: (file: string, body: Uint8Array | string) => void;
}

export interface AuthHelpersResult {
  project: string;
  files: string[];
  /** init.json came from the project's Hosting (else from webConfig). */
  initFromHosting: boolean;
}

const nodeWrite = (dist: string) => {
  // node only: required lazily so a browser bundle never pulls node:fs
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('node:path') as typeof import('node:path');
  return (file: string, body: Uint8Array | string) => {
    const to = path.join(dist, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, body);
  };
};

/**
 * Write the helper files into `dist`. Errors (any HTTP failure) fail the
 * whole run: a site whose authDomain points at itself without them cannot
 * sign anyone in.
 */
export function writeAuthHelpers$(dist: string, options: AuthHelpersOptions = {}): Observable<AuthHelpersResult> {
  const project = (options.project ?? LAMBFORGE_ACCOUNTS_PROJECT).trim();
  if (!/^[a-z0-9-]+$/.test(project)) {
    return throwError(() => new Error(`auth-helpers: not a Firebase project id: ${project}`));
  }
  const fetchImpl = options.fetch ?? (globalThis.fetch as typeof fetch);
  const write = options.write ?? nodeWrite(dist);
  const base = `https://${project}.firebaseapp.com`;
  const get$ = (path: string) => defer(() => fetchImpl(`${base}/${path}`));
  const files$ = from(AUTH_HELPER_FILES).pipe(
    concatMap(([path, file]) =>
      get$(path).pipe(
        switchMap((res) => {
          if (!res.ok) return throwError(() => new Error(`auth-helpers: ${base}/${path}: HTTP ${res.status}`));
          return defer(() => res.arrayBuffer());
        }),
        map((buf) => {
          const body = new Uint8Array(buf);
          write(file, file.endsWith('.html') ? absoluteScripts(new TextDecoder().decode(body)) : body);
          return file;
        }),
      ),
    ),
    reduce((all, file) => [...all, file], [] as string[]),
  );
  return files$.pipe(
    switchMap((files) =>
      get$(AUTH_INIT_FILE).pipe(
        switchMap((res) => (res.ok ? defer(() => res.text()).pipe(map((text) => ({ text, hosting: true }))) : [{ text: JSON.stringify({ projectId: project, ...definedOnly(options.webConfig) }), hosting: false }])),
        map(({ text, hosting }) => {
          // the app's own authDomain etc. win over Hosting's (which names
          // <project>.firebaseapp.com)
          if (hosting && options.webConfig) {
            text = JSON.stringify({ ...JSON.parse(text), ...definedOnly(options.webConfig) }, null, 2);
          }
          write(AUTH_INIT_FILE, text);
          return { project, files: [...files, AUTH_INIT_FILE], initFromHosting: hosting };
        }),
      ),
    ),
  );
}
