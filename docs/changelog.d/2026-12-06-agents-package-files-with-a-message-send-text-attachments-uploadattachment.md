## 2026-12-06 - agents-package: Files with a message: send(text, { attachments }), uploadAttachment, attachment error codes

**Feature:** agents-package · **Type:** feat

- `send(text, { attachments: [{ name, mimeType?, data }] })` uploads each
  file to storage through a signed URL (`createAgentAttachmentUpload`, then
  a PUT), keeping the order, and sends their ids with the message.
  `client.uploadAttachment(agent, file)` and `send(text, { attachmentIds })`
  upload ahead of time. The data can be a Blob / File, Buffer, Uint8Array,
  ArrayBuffer or base64 string (new `src/attachments.ts`).
- Types: `AttachmentInput`, `AttachmentUpload`, `MessageAttachment`,
  `AgentMessage.attachments`, `EmbedAgent.allowAttachments`,
  `AgentEmbedSettings.allowAttachments` and `maxMessageLength`. Error codes:
  `attachments-off`, `attachments-unsupported`, `attachment-invalid`,
  `attachment-too-large`, `attachment-limit`, `attachment-missing`,
  `attachment-not-uploaded`. Needs graphql-server with feature
  chat-attachments (it unblocks Accountant A5).
- **Test:** run `npm test -w @lambforge/agents`. `test/attachments.test.ts`
  checks the bytes for each data kind, the upload order, the PUT
  Content-Type, the ids in the send, no `attachments` variable without
  files, no send after a refused PUT, and the error codes.
- **Debug:** `Uploading X failed (403)` means the PUT's Content-Type does
  not match the signed one, or the URL expired (15 min). A CORS error in a
  browser means the bucket's CORS. `attachments-off` means the agent's
  Embed switch is off.
- **Verification:** 31/31 tests (6 new); tsc clean. Not published: it
  waits for the owner's review and the graphql-server deploy.
