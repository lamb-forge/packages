## 2026-12-22 - sdk-package: Built .js and .d.ts files are no longer committed

**Feature:** sdk-package · **Type:** repo

- The root files (`auth.js`, `sign-in.d.ts`, ...) are written by `npm run build`
  (`scripts/root-entries.ts`) and ignored by git; the npm package still has them.
- `bin/lambforge-auth-helpers.js` is now `src/auth-helpers-cli.ts`, built to `dist/`.
- **Test:** `npm run build && npm test` in `packages/sdk` (exports.test.ts).
- **Debug:** a missing root file = not in `files` of `package.json`, or no build.
- **Verification:** packed and compared with 0.1.14 from npm: same files but the command; clean clone builds.
