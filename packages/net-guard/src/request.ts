import {
  IncomingHttpHeaders,
  IncomingMessage,
  request as httpRequest,
} from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Transform } from 'node:stream';
import {
  constants as zlib,
  createBrotliDecompress,
  createGunzip,
  createInflate,
} from 'node:zlib';

import { RequestFailed, safeError } from './errors';
import { createPublicOnlyLookup, LookupFunction, Resolver } from './lookup';
import { PublicUrlOptions, urlRefusal } from './url';

export type HeadersLike =
  | Headers
  | Array<[string, string]>
  | Record<string, string | string[] | number | undefined>;

export interface GuardedRequestOptions extends PublicUrlOptions {
  /** Default `GET`. */
  method?: string;
  headers?: HeadersLike;
  body?: string | Uint8Array;
  signal?: AbortSignal;
  /** Most bytes of the (decoded) body kept; more is cut (`cut: true`).
      Default 5 MiB. */
  maxBytes?: number;
  /** The whole request, every redirect hop included. Default 30 s. */
  timeoutMs?: number;
  /** Redirects to follow, each hop checked again like the first URL.
      Default 0: a 3xx comes back as it is (status + `location`). */
  maxRedirects?: number;
  /** `'text'` (default, UTF-8) or `'buffer'`. */
  responseType?: 'text' | 'buffer';
  /** Undo gzip / deflate / br. Default true. */
  decompress?: boolean;
  /** The DNS resolver (tests). Default `dns.lookup`. */
  resolve?: Resolver;
}

export interface GuardedResponse<B = string> {
  status: number;
  statusText: string;
  /** The URL that answered (after redirects). */
  url: string;
  redirected: boolean;
  headers: {
    /** A header (case-insensitive); several values joined with `, `. */
    get(name: string): string | null;
    raw: IncomingHttpHeaders;
  };
  /** Decoded body, at most `maxBytes`. */
  body: B;
  /** The body was longer than `maxBytes` (or broke off) and was cut. */
  cut: boolean;
}

export const REQUEST_DEFAULTS = {
  maxBytes: 5 * 1024 * 1024,
  timeoutMs: 30_000,
};

/** Lower-case header record; `content-length` is always computed. */
export function headerRecord(headers?: HeadersLike): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  const put = (k: string, v: unknown) => {
    if (v === undefined || v === null) return;
    out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  };
  if (typeof (headers as Headers).forEach === 'function' && !Array.isArray(headers)) {
    (headers as Headers).forEach((v, k) => put(k, v));
  } else if (Array.isArray(headers)) {
    headers.forEach(([k, v]) => put(k, v));
  } else {
    Object.entries(headers).forEach(([k, v]) => put(k, v));
  }
  delete out['content-length'];
  return out;
}

/** A zlib stream for the answer's `content-encoding`, or null. Cut and
    broken bodies yield what could be decoded (sync flush). */
export function decoderFor(encoding: string | string[] | undefined): Transform | null {
  const e = String(encoding ?? '').trim().toLowerCase();
  if (e === 'gzip' || e === 'x-gzip') {
    return createGunzip({ finishFlush: zlib.Z_SYNC_FLUSH });
  }
  if (e === 'deflate') return createInflate({ finishFlush: zlib.Z_SYNC_FLUSH });
  if (e === 'br') {
    return createBrotliDecompress({
      finishFlush: zlib.BROTLI_OPERATION_FLUSH,
    });
  }
  return null;
}

export interface OpenOptions extends PublicUrlOptions {
  method: string;
  headers: Record<string, string>;
  body?: Uint8Array | string;
  signal?: AbortSignal;
  lookup: LookupFunction;
  /** Socket idle timeout (ms). */
  idleTimeoutMs?: number;
}

/**
 * One request, no redirects: the URL is checked (`urlRefusal` - IP
 * literals included, which Node never hands to `lookup`), the connection
 * resolves through the public-only lookup, no shared agent, no proxy.
 * Resolves with the response as soon as its head arrives.
 */
export function openGuarded(url: URL, o: OpenOptions): Promise<IncomingMessage> {
  return new Promise<IncomingMessage>((resolve, reject) => {
    const refusal = urlRefusal(url, o);
    if (refusal) {
      reject(refusal);
      return;
    }
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const headers = { ...o.headers };
    if (o.body !== undefined) {
      headers['content-length'] = String(Buffer.byteLength(o.body));
    }
    let req;
    try {
      req = request(
        url,
        {
          method: o.method,
          headers,
          lookup: o.lookup as never,
          agent: false,
          signal: o.signal,
          timeout: o.idleTimeoutMs,
        },
        resolve,
      );
    } catch (e) {
      reject(safeError(e));
      return;
    }
    req.on('timeout', () =>
      req.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })),
    );
    req.on('error', (e) => reject(safeError(e)));
    if (o.body !== undefined) req.write(o.body);
    req.end();
  });
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'proxy-authorization'];

/**
 * The next hop of a redirect, as `fetch` would make it: 303 (and 301 / 302
 * after a POST) turns into a GET without a body; credentials are dropped
 * when the origin changes. The new URL is checked by `openGuarded`.
 */
export function redirectHop(
  from: URL,
  status: number,
  location: string,
  hop: { method: string; headers: Record<string, string>; body?: Uint8Array | string },
): { url: URL; method: string; headers: Record<string, string>; body?: Uint8Array | string } {
  const url = new URL(location, from);
  const headers = { ...hop.headers };
  let { method, body } = hop;
  if (
    (status === 303 && method !== 'HEAD') ||
    ((status === 301 || status === 302) && method === 'POST')
  ) {
    method = 'GET';
    body = undefined;
    delete headers['content-type'];
  }
  if (url.origin !== from.origin) {
    CREDENTIAL_HEADERS.forEach((h) => delete headers[h]);
  }
  return { url, method, headers, body };
}

/** Read a response body: decoded, cut at `maxBytes`. */
function readBody(
  res: IncomingMessage,
  maxBytes: number,
  decompress: boolean,
  failure: () => Error | null,
): Promise<{ body: Buffer; cut: boolean }> {
  return new Promise((resolve, reject) => {
    let decoder = decompress ? decoderFor(res.headers['content-encoding']) : null;
    const out: Buffer[] = [];
    const raw: Buffer[] = [];
    let outSize = 0;
    let rawSize = 0;
    let cut = false;
    let settled = false;
    let ended = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({ body: Buffer.concat(out), cut });
    };
    const fail = (e: unknown) => {
      if (settled) return;
      if (out.length || cut) {
        cut = true;
        finish();
        return;
      }
      settled = true;
      reject(failure() ?? safeError(e));
    };
    const stop = () => {
      cut = true;
      finish();
      res.destroy();
      decoder?.destroy();
    };
    const take = (chunk: Buffer) => {
      if (settled) return;
      const room = maxBytes - outSize;
      if (chunk.byteLength > room) {
        out.push(chunk.subarray(0, room));
        outSize += room;
        stop();
        return;
      }
      out.push(chunk);
      outSize += chunk.byteLength;
    };
    if (decoder) {
      decoder.on('data', take);
      decoder.on('end', finish);
      decoder.on('error', () => {
        /* not really compressed (or broken from the first byte): the bytes
           as they came; broken later: what was decoded, marked cut */
        if (out.length) {
          cut = true;
          finish();
          res.destroy();
          return;
        }
        decoder = null;
        raw.splice(0).forEach(take);
        if (ended) finish();
      });
    }
    res.on('data', (chunk: Buffer) => {
      if (settled) return;
      if (!decoder) {
        take(chunk);
        return;
      }
      rawSize += chunk.byteLength;
      if (rawSize > maxBytes) {
        stop();
        return;
      }
      raw.push(chunk);
      decoder.write(chunk);
    });
    res.on('end', () => {
      ended = true;
      if (decoder) decoder.end();
      else finish();
    });
    res.on('error', fail);
    res.on('close', () => {
      if (settled) return;
      if (!res.complete) {
        fail(failure() ?? Object.assign(new Error('closed'), { code: 'ECONNRESET' }));
        return;
      }
      if (!decoder) finish();
    });
  });
}

/**
 * One HTTP(S) request whose connection goes ONLY to public addresses - the
 * `fetch` replacement for URLs a user typed. The URL is checked first
 * (`urlRefusal` with these options), names resolve through the public-only
 * lookup (the check and the connection are one DNS answer), redirects are
 * not followed unless `maxRedirects` (each hop checked again), the body is
 * capped and decoded, the whole request has a deadline.
 *
 * Rejects with `UrlRefused` (`EURL`), `AddressRefused` (`EPRIVATE`) or
 * `RequestFailed` (a short text without addresses; the original error is
 * its `cause`). An HTTP error status is an answer, not a rejection.
 */
export function guardedRequest(
  url: string | URL,
  options?: GuardedRequestOptions & { responseType?: 'text' },
): Promise<GuardedResponse<string>>;
export function guardedRequest(
  url: string | URL,
  options: GuardedRequestOptions & { responseType: 'buffer' },
): Promise<GuardedResponse<Buffer>>;
export async function guardedRequest(
  url: string | URL,
  options: GuardedRequestOptions = {},
): Promise<GuardedResponse<string | Buffer>> {
  const maxBytes = options.maxBytes ?? REQUEST_DEFAULTS.maxBytes;
  const timeoutMs = options.timeoutMs ?? REQUEST_DEFAULTS.timeoutMs;
  const lookup = createPublicOnlyLookup({
    allowPrivate: options.allowPrivate,
    resolve: options.resolve,
  });
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const failure = (): Error | null =>
    timedOut
      ? new RequestFailed('timed out', 'ETIMEDOUT')
      : controller.signal.aborted
        ? new RequestFailed('aborted', 'ABORT_ERR')
        : null;

  try {
    let current: URL;
    try {
      current = url instanceof URL ? url : new URL(String(url));
    } catch {
      throw urlRefusal(String(url), options);
    }
    let hop = {
      method: (options.method ?? 'GET').toUpperCase(),
      headers: headerRecord(options.headers),
      body: options.body as Uint8Array | string | undefined,
    };
    for (let redirects = 0; ; redirects++) {
      let res: IncomingMessage;
      try {
        res = await openGuarded(current, {
          ...options,
          ...hop,
          signal: controller.signal,
          lookup,
        });
      } catch (e) {
        throw failure() ?? safeError(e);
      }
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if (
        REDIRECTS.has(status) &&
        location &&
        redirects < (options.maxRedirects ?? 0)
      ) {
        res.resume();
        res.destroy();
        let next;
        try {
          next = redirectHop(current, status, location, hop);
        } catch {
          throw urlRefusal('', options);
        }
        current = next.url;
        hop = { method: next.method, headers: next.headers, body: next.body };
        continue;
      }
      const { body, cut } = await readBody(
        res,
        maxBytes,
        options.decompress !== false,
        failure,
      );
      const raw = res.headers;
      return {
        status,
        statusText: res.statusMessage ?? '',
        url: current.href,
        redirected: redirects > 0,
        headers: {
          get(name: string) {
            const v = raw[String(name).toLowerCase()];
            if (v === undefined) return null;
            return Array.isArray(v) ? v.join(', ') : String(v);
          },
          raw,
        },
        body: options.responseType === 'buffer' ? body : body.toString('utf8'),
        cut,
      };
    }
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}
