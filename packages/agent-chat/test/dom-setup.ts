import { Window } from 'happy-dom';

/** A browser-like global scope (happy-dom), before the element loads. */
export const win = new Window({ url: 'https://shop.example.com/' });
const g = globalThis as Record<string, unknown>;
for (const key of Object.getOwnPropertyNames(win)) {
  if (key in g) continue;
  try {
    g[key] = (win as unknown as Record<string, unknown>)[key];
  } catch {
    /* not copyable */
  }
}
// Node has its own Event classes; the DOM must get happy-dom's
for (const key of ['Event', 'CustomEvent', 'KeyboardEvent', 'MessageEvent', 'FocusEvent', 'InputEvent']) {
  g[key] = (win as unknown as Record<string, unknown>)[key];
}
g.window = win;
g.document = win.document;
g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
