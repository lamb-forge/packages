import { TAG } from './element';

/**
 * The script-tag build (agent-chat.js): the element (registered by its
 * decorator) and, when the
 * script tag carries data-* settings, adds the chat to the page:
 *
 * <script src=".../agent-chat.js" data-key="lfp_..." data-agent="Support"></script>
 */
const script = document.currentScript as HTMLScriptElement | null;
const ATTRS: Record<string, string> = {
  key: 'publishable-key',
  tokenUrl: 'token-url',
  agent: 'agent',
  agents: 'agents',
  url: 'url',
  mode: 'mode',
  position: 'position',
  locale: 'locale',
  title: 'title',
  theme: 'theme',
  open: 'open',
  turnstileSitekey: 'turnstile-sitekey',
  turnstileUrl: 'turnstile-url',
};

if (script && (script.dataset.key || script.dataset.tokenUrl)) {
  const mount = () => {
    const el = document.createElement(TAG);
    for (const [data, attr] of Object.entries(ATTRS)) {
      const value = script.dataset[data];
      if (value !== undefined) el.setAttribute(attr, value);
    }
    document.body.append(el);
  };
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
}
