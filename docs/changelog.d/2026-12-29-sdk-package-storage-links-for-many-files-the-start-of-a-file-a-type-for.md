## 2026-12-29 - sdk-package: Storage: links for many files, the start of a file, a type for a link

**Feature:** sdk-package · **Type:** feat

- bucket.links(files) with one request, read(key, { first }) and link(key, { type }); readLink takes its options as an object
- **Test:** npm test in packages/sdk
- **Debug:** error.status 404 = no such file
- **Verification:** 91 tests, the documents checked against the server's schema
