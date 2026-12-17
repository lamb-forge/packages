import { Readable } from 'node:stream';

import { RequestFailed, safeError } from './errors';
import { createPublicOnlyLookup, Resolver } from './lookup';
import { decoderFor, headerRecord, openGuarded, REQUEST_DEFAULTS } from './request';
import { PublicUrlOptions } from './url';

export interface GuardedFetchOptions extends PublicUrlOptions {
  /** Most bytes of one response body; past it the body stream errors.
      Default 5 MiB. */
  maxBytes?: number;
  /** A socket silent for this long is closed. Default 120 s (long enough
      for server-sent events). Use `AbortSignal.timeout()` in `init.signal`
      for a deadline on the whole call. */
  idleTimeoutMs?: number;
  /** Undo gzip / deflate / br, as `fetch` does. Default true. */
  decompress?: boolean;
  /** The DNS resolver (tests). Default `dns.lookup`. */
  resolve?: Resolver;
}

export type GuardedFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

/**
 * A `fetch` (same signature, a standard `Response` with a streamed body)
 * that only reaches public addresses - for libraries that take a `fetch`
 * option (MCP / OpenAI / other SDK transports). Global `fetch` cannot be
 * guarded without a dependency: it resolves names itself, after any check.
 *
 * Differences from `fetch`: redirects are never followed (a 3xx comes back
 * as it is; `redirect: 'error'` rejects), the body is capped at `maxBytes`,
 * no proxy, refusals are `UrlRefused` / `AddressRefused`, other failures
 * `RequestFailed` with a text that names no address.
 */
export function createGuardedFetch(options: GuardedFetchOptions = {}): GuardedFetch {
  const lookup = createPublicOnlyLookup({
    allowPrivate: options.allowPrivate,
    resolve: options.resolve,
  });
  const maxBytes = options.maxBytes ?? REQUEST_DEFAULTS.maxBytes;
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const body = request.body
      ? new Uint8Array(await request.arrayBuffer())
      : undefined;
    const res = await openGuarded(url, {
      ...options,
      method: request.method,
      headers: headerRecord(request.headers),
      body,
      signal: init?.signal ?? (input instanceof Request ? input.signal : undefined),
      lookup,
      idleTimeoutMs: options.idleTimeoutMs ?? 120_000,
    });
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && request.redirect === 'error') {
      res.destroy();
      throw new RequestFailed('redirects are not followed', 'EREDIRECT');
    }
    if (status < 200 || status > 599) {
      res.destroy();
      throw new RequestFailed('unexpected answer', 'EPROTO');
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(res.headers)) {
      if (v === undefined) continue;
      for (const one of Array.isArray(v) ? v : [v]) headers.append(k, one);
    }
    const nullBody =
      [204, 205, 304].includes(status) || request.method === 'HEAD';
    if (nullBody) {
      res.resume();
      return new Response(null, { status, statusText: res.statusMessage, headers });
    }
    const decoder =
      options.decompress === false ? null : decoderFor(res.headers['content-encoding']);
    const source: Readable = decoder ? res.pipe(decoder) : res;
    let size = 0;
    const capped = new ReadableStream<Uint8Array>({
      start(controller) {
        const fail = (e: unknown) => {
          res.destroy();
          decoder?.destroy();
          try {
            controller.error(safeError(e));
          } catch {
            /* already closed */
          }
        };
        source.on('data', (chunk: Buffer) => {
          size += chunk.byteLength;
          if (size > maxBytes) {
            fail(new RequestFailed('response too large', 'ETOOLARGE'));
            return;
          }
          controller.enqueue(new Uint8Array(chunk));
        });
        source.on('end', () => {
          try {
            controller.close();
          } catch {
            /* already errored */
          }
        });
        source.on('error', fail);
        if (decoder) res.on('error', fail);
      },
      cancel() {
        res.destroy();
        decoder?.destroy();
      },
    });
    return new Response(capped, {
      status,
      statusText: res.statusMessage,
      headers,
    });
  };
}

/** `createGuardedFetch()` with the defaults. */
export const guardedFetch: GuardedFetch = createGuardedFetch();
