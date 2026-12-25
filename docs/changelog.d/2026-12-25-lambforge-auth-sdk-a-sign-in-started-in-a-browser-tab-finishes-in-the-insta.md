## 2026-12-25 - lambforge-auth: SDK: a sign-in started in a browser tab finishes in the installed app

**Feature:** lambforge-auth · **Type:** fix

- `@lambforge/sdk/sign-in` keeps a sign-in on its way in localStorage, under its `state`, for an hour, and takes it once.
  It was in sessionStorage. A phone with the site installed as an app opens the return address in the app's window, which
  never saw the tab's sessionStorage: "not-this-sign-in", and the code was never used.
- Several tabs may sign in at once (the newest 10 are kept). An answer with an unknown `state` is still refused without a
  request.
- **Test:** `npm test` in `packages/sdk` ("is finished by the window of the installed app, once", "two tabs signing in at once").
- **Debug:** `hosted_auth_session` rows of the person whose code was never used, followed by one that was = the first answer
  went to a window that could not finish it. Look at localStorage `lambforge-sign-in:<client id>:started`.
- **Verification:** 27 sign-in tests pass; tsc clean.
