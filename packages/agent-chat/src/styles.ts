/** Shadow-DOM styles. Theme with `--lf-chat-*` variables or `::part()`. */
export const STYLES = `
:host {
  --_accent: var(--lf-chat-accent, #4f46e5);
  --_accent-fg: var(--lf-chat-accent-fg, #ffffff);
  --_bg: var(--lf-chat-bg, #ffffff);
  --_fg: var(--lf-chat-fg, #111827);
  --_muted: var(--lf-chat-muted, #6b7280);
  --_border: var(--lf-chat-border, #e5e7eb);
  --_bot-bg: var(--lf-chat-bot-bg, #f3f4f6);
  --_bot-fg: var(--lf-chat-bot-fg, var(--_fg));
  --_user-bg: var(--lf-chat-user-bg, var(--_accent));
  --_user-fg: var(--lf-chat-user-fg, var(--_accent-fg));
  --_error: var(--lf-chat-error, #b91c1c);
  --_radius: var(--lf-chat-radius, 12px);
  --_font: var(--lf-chat-font, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif);
  --_width: var(--lf-chat-width, 380px);
  --_height: var(--lf-chat-height, min(640px, calc(100vh - 120px)));
  --_offset: var(--lf-chat-offset, 20px);
  --_z: var(--lf-chat-z-index, 2147483000);
  --_launcher: var(--lf-chat-launcher-size, 56px);
  --_shadow: var(--lf-chat-shadow, 0 12px 40px rgba(0, 0, 0, 0.18));
  font-family: var(--_font);
  color: var(--_fg);
  font-size: 15px;
  line-height: 1.45;
}
:host([theme='dark']) {
  --_bg: var(--lf-chat-bg, #111827);
  --_fg: var(--lf-chat-fg, #f9fafb);
  --_muted: var(--lf-chat-muted, #9ca3af);
  --_border: var(--lf-chat-border, #374151);
  --_bot-bg: var(--lf-chat-bot-bg, #1f2937);
  --_error: var(--lf-chat-error, #f87171);
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
button { font: inherit; cursor: pointer; }

.launcher {
  position: fixed;
  bottom: var(--_offset);
  right: var(--_offset);
  width: var(--_launcher);
  height: var(--_launcher);
  border-radius: 50%;
  border: 0;
  background: var(--_accent);
  color: var(--_accent-fg);
  box-shadow: var(--_shadow);
  z-index: var(--_z);
  display: grid;
  place-items: center;
}
:host([position='bottom-left']) .launcher { right: auto; left: var(--_offset); }
.launcher svg { width: 26px; height: 26px; }

.panel {
  display: flex;
  flex-direction: column;
  background: var(--_bg);
  color: var(--_fg);
  border: 1px solid var(--_border);
  border-radius: var(--_radius);
  overflow: hidden;
}
:host(:not([mode])) .panel,
:host([mode='drawer']) .panel {
  position: fixed;
  bottom: calc(var(--_offset) + var(--_launcher) + 12px);
  right: var(--_offset);
  width: var(--_width);
  height: var(--_height);
  box-shadow: var(--_shadow);
  z-index: var(--_z);
}
:host([position='bottom-left']) .panel { right: auto; left: var(--_offset); }
:host([mode='inline']) .panel { width: 100%; height: var(--lf-chat-height, 560px); }
:host([mode='fullscreen']) .panel {
  position: fixed; inset: 0; border-radius: 0; border: 0; z-index: var(--_z);
}
@media (max-width: 640px) {
  :host(:not([mode])) .panel,
  :host([mode='drawer']) .panel {
    inset: 0; width: auto; height: auto; border-radius: 0; border: 0;
    height: 100dvh;
  }
}

header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--_border);
}
header .title { font-weight: 600; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
header select {
  font: inherit; color: inherit; background: transparent;
  border: 1px solid var(--_border); border-radius: 8px; padding: 4px 6px; max-width: 45%;
}
.icon {
  border: 0; background: transparent; color: var(--_muted);
  width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center;
}
.icon:hover, .icon:focus-visible { background: var(--_bot-bg); color: var(--_fg); }
.icon svg { width: 18px; height: 18px; }
:host([mode='inline']) .close { display: none; }

.messages {
  flex: 1;
  overflow-y: auto;
  padding: 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  scrollbar-width: thin;
}
.msg { max-width: 85%; padding: 8px 12px; border-radius: var(--_radius); overflow-wrap: anywhere; }
.msg.user { align-self: flex-end; background: var(--_user-bg); color: var(--_user-fg); white-space: pre-wrap; }
.msg.assistant { align-self: flex-start; background: var(--_bot-bg); color: var(--_bot-fg); }
.msg p { margin: 0 0 6px; }
.msg p:last-child { margin-bottom: 0; }
.msg ul, .msg ol { margin: 4px 0 6px; padding-left: 20px; }
.msg pre { margin: 6px 0; padding: 8px; overflow-x: auto; border-radius: 8px; background: rgba(0,0,0,0.06); font-size: 13px; }
.msg code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
.msg a { color: inherit; }
.msg.live > :last-child::after { content: '\\258D'; margin-left: 1px; opacity: 0.6; animation: lf-caret 1s steps(1) infinite; }
@keyframes lf-caret { 50% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .msg.live > :last-child::after { animation: none; } }
.tools { font-size: 12px; color: var(--_muted); margin-top: 4px; }
.cost { font-size: 12px; color: var(--_muted); margin-top: 4px; font-variant-numeric: tabular-nums; }
.rate { display: flex; align-items: center; gap: 2px; margin-top: -6px; }
.thumb {
  border: 0; background: transparent; color: var(--_muted);
  width: 26px; height: 26px; border-radius: 6px; display: grid; place-items: center; cursor: pointer;
}
.thumb svg { width: 14px; height: 14px; }
.thumb:hover, .thumb:focus-visible { background: var(--_bot-bg); color: var(--_fg); }
.thumb.on { color: var(--_accent); }
.thanks { font-size: 12px; color: var(--_muted); margin-left: 4px; }
.comment { display: flex; gap: 6px; align-items: center; max-width: 85%; }
.comment input {
  flex: 1; min-width: 0; font: inherit; font-size: 13px; color: var(--_fg); background: var(--_bg);
  border: 1px solid var(--_border); border-radius: 8px; padding: 6px 8px;
}
.comment button {
  border: 1px solid var(--_border); background: transparent; color: var(--_fg);
  border-radius: 8px; padding: 5px 9px; font-size: 13px; cursor: pointer;
}
.comment button[type='submit'] { border-color: var(--_accent); color: var(--_accent); }
.comment .skip { color: var(--_muted); }

.welcome { color: var(--_muted); }
.suggestions { display: flex; flex-wrap: wrap; gap: 6px; }
.suggestions button {
  border: 1px solid var(--_border); background: transparent; color: var(--_fg);
  border-radius: 999px; padding: 6px 10px; font-size: 13px; text-align: left;
}
.suggestions button:hover, .suggestions button:focus-visible { border-color: var(--_accent); }

.status { font-size: 13px; color: var(--_muted); padding: 0 12px 6px; min-height: 0; }
.status.error { color: var(--_error); }
.dots::after { content: '...'; animation: dots 1.2s steps(4, end) infinite; display: inline-block; width: 1.2em; overflow: hidden; vertical-align: bottom; }
@keyframes dots { from { width: 0; } to { width: 1.2em; } }
@media (prefers-reduced-motion: reduce) { .dots::after { animation: none; } }

.turnstile { padding: 0 12px 6px; }
.turnstile iframe { border: 0; width: 100%; height: 70px; }

form {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--_border);
  align-items: flex-end;
}
textarea {
  flex: 1;
  resize: none;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid var(--_border);
  border-radius: 10px;
  padding: 8px 10px;
  max-height: 140px;
  min-height: 40px;
}
textarea:focus-visible { outline: 2px solid var(--_accent); outline-offset: 0; border-color: transparent; }
.send {
  border: 0; border-radius: 10px; background: var(--_accent); color: var(--_accent-fg);
  padding: 0 14px; height: 40px; font-weight: 600;
}
.send:disabled { opacity: 0.5; cursor: default; }
.attach { flex: none; height: 40px; }
.attach:disabled { opacity: 0.5; cursor: default; }
.files {
  list-style: none; margin: 0; padding: 8px 12px 0; display: flex; flex-wrap: wrap; gap: 6px;
  border-top: 1px solid var(--_border);
}
.file {
  display: inline-flex; align-items: center; gap: 2px; max-width: 100%;
  border: 1px solid var(--_border); border-radius: 999px; padding: 2px 2px 2px 10px; font-size: 13px;
}
.file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; }
.file-remove {
  border: 0; background: transparent; color: var(--_muted); width: 22px; height: 22px;
  border-radius: 999px; display: grid; place-items: center; padding: 0;
}
.file-remove:hover, .file-remove:focus-visible { background: var(--_bot-bg); color: var(--_fg); }
.file-remove svg { width: 14px; height: 14px; }
.files + form { border-top: 0; }
.msg-files { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.msg-file { font-size: 12px; padding: 1px 8px; border-radius: 999px; background: rgba(255,255,255,0.2); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;
