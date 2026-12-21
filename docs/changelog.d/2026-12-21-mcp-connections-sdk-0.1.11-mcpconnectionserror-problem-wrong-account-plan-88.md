## 2026-12-21 - mcp-connections: sdk 0.1.11: McpConnectionsError problem wrong-account (plan 88 step 4)

**Feature:** mcp-connections · **Type:** feat

- `ConnectionProblem` gets `wrong-account`, mapped from the platform code `mcp-wrong-account`: an app's people only reach their own project's MCP server, and Lambforge accounts never reach an app's.
- **Test:** `npm test -w packages/sdk`.
- **Debug:** `wrong-account` = the person signed in with the other kind of account.
- **Verification:** 61 tests, build, lint.
