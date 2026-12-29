## 2026-12-29 - sdk-package: Storage: a clean etag from a browser upload

**Feature:** sdk-package · **Type:** feat

- sendFile in a browser gives the etag without the end of its line, which refused files sent in parts
- **Test:** npm test in packages/sdk (a fake XMLHttpRequest)
- **Debug:** 403 or InvalidPart at finishUpload
- **Verification:** 89 tests
