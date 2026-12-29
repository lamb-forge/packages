## 2026-12-29 - sdk-package: Storage: the files of a project

**Feature:** sdk-package · **Type:** feat

- lf.storage: buckets, upload, list, link, read and delete with an API key; @lambforge/sdk/storage sends a file from the browser straight to the storage, in parts when it is big
- **Test:** npm test in packages/sdk
- **Debug:** error.problem / storageProblemOf(error)
- **Verification:** 88 tests; the operations are valid against graphql-server's schema
