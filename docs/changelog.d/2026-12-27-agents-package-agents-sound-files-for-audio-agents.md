## 2026-12-27 - agents-package: Agents: sound files for audio agents

**Feature:** agents-package · **Type:** feat

- `send('', { attachments: [sound] })` to an agent of the kind Audio (graphql-server feature audio-agents): `ACCEPTED_SOUND_TYPES`, `ATTACHMENT_LIMITS.audioBytes` (15 MB), extensions webm / m4a / ogg / mp3 / wav. Kept out of `ACCEPTED_ATTACHMENT_TYPES`: the chat widget's file picker does not offer sound.
- `bareType`: a recorder's `audio/webm;codecs=opus` is sent as `audio/webm`, the only name the API and the signed URL know.
- Codes `audio-off`, `audio-cap-reached`.
- **Test:** `npm test -w @lambforge/agents`.
- **Debug:** `attachment-invalid` for a recording = its type is not in `ACCEPTED_SOUND_TYPES`; `attachments-unsupported` = the agent is a chat agent.
- **Verification:** 63 tests pass, `npm run lint` and `npm run build` clean.
