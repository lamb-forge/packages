/**
 * A Cloudflare Turnstile token for an anonymous session. Either the site's
 * own widget (`sitekey`; its hostname must be one of the publishable key's
 * sites) or Lambforge's hosted challenge page in an iframe, which posts
 * the token back to this page only (`postMessage` to our origin).
 */

export const HOSTED_TURNSTILE_URL = 'https://lambforge.com/agent-turnstile.html';
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TIMEOUT_MS = 120_000;

interface TurnstileApi {
  render(
    el: HTMLElement,
    opts: Record<string, unknown>,
  ): string | undefined;
  remove(id: string): void;
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(doc: Document): Promise<TurnstileApi> {
  const win = doc.defaultView as unknown as { turnstile?: TurnstileApi };
  if (win?.turnstile) return Promise.resolve(win.turnstile);
  if (!loading) {
    loading = new Promise<TurnstileApi>((resolve, reject) => {
      const s = doc.createElement('script');
      s.src = SCRIPT;
      s.async = true;
      s.onload = () =>
        win.turnstile ? resolve(win.turnstile) : reject(new Error('turnstile did not load'));
      s.onerror = () => {
        loading = null;
        reject(new Error('turnstile did not load'));
      };
      doc.head.append(s);
    });
  }
  return loading;
}

export function turnstileToken(opts: {
  host: HTMLElement;
  sitekey?: string | null;
  hostedUrl?: string | null;
}): Promise<string> {
  const doc = opts.host.ownerDocument;
  if (opts.sitekey) {
    return loadTurnstile(doc).then(
      (api) =>
        new Promise<string>((resolve, reject) => {
          const box = doc.createElement('div');
          opts.host.append(box);
          let id: string | undefined;
          const end = () => {
            try {
              if (id) api.remove(id);
            } catch {
              /* gone */
            }
            box.remove();
          };
          id = api.render(box, {
            sitekey: opts.sitekey,
            appearance: 'interaction-only',
            callback: (token: string) => {
              end();
              resolve(token);
            },
            'error-callback': () => {
              end();
              reject(new Error('turnstile failed'));
            },
          });
        }),
    );
  }
  const url = new URL(opts.hostedUrl || HOSTED_TURNSTILE_URL);
  const win = doc.defaultView!;
  url.searchParams.set('origin', win.location.origin);
  return new Promise<string>((resolve, reject) => {
    const frame = doc.createElement('iframe');
    frame.title = 'Bot check';
    frame.src = url.href;
    const timer = setTimeout(() => done(new Error('turnstile timed out')), TIMEOUT_MS);
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== url.origin || ev.source !== frame.contentWindow) return;
      const data = ev.data as { type?: string; token?: string; error?: string };
      if (data?.type !== 'lambforge-turnstile') return;
      if (data.token) done(null, data.token);
      else done(new Error(data.error || 'turnstile failed'));
    };
    const done = (err: Error | null, token?: string) => {
      clearTimeout(timer);
      win.removeEventListener('message', onMessage);
      frame.remove();
      if (err) reject(err);
      else resolve(token!);
    };
    win.addEventListener('message', onMessage);
    opts.host.append(frame);
  });
}
