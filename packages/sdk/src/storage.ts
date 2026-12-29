/**
 * `@lambforge/sdk/storage`: the browser half of Storage (it works on a server
 * too). Your server asks Lambforge for an upload (`lf.storage.bucket('files')
 * .startUpload(...)`), the browser sends the bytes straight to the storage
 * with it, your server finishes it. No key and no Lambforge address here.
 *
 *   sendFile(file, upload).subscribe(({ sent, size, parts }) => ...)
 *   // the last value has `parts`: give them to finishUpload(upload.id, parts)
 */
import { concat, defer, from, Observable, of, throwError, timer } from 'rxjs';
import { ajax } from 'rxjs/ajax';
import { filter, map, mergeMap, retry, scan, switchMap } from 'rxjs/operators';

import { sdkError } from './errors';

/** An upload Lambforge allowed: one link per part, only for these sizes. */
export interface StorageUpload {
  id: string;
  /** the content type it was asked with; the links take no other */
  type: string;
  expiresAt: string;
  parts: StorageUploadPart[];
}

export interface StorageUploadPart {
  number: number;
  /** exactly this many bytes */
  size: number;
  url: string;
}

/** What the storage answered for a part. */
export interface SentPart {
  number: number;
  etag: string;
}

export interface UploadProgress {
  /** bytes sent so far */
  sent: number;
  size: number;
  /** only in the last value: everything has arrived */
  parts: SentPart[] | null;
}

/** The fetch of Node or a browser, as much of it as is needed here. */
export type BytesFetch = (
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: Blob; signal?: AbortSignal },
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface SendOptions {
  /** parts at the same time, default 4 */
  parallel?: number;
  /** how often a part is tried again when the network fails, default 3 */
  retries?: number;
  /** used instead of XMLHttpRequest and the global fetch (tests) */
  fetch?: BytesFetch;
}

interface PartState {
  number: number;
  sent: number;
  etag: string | null;
}

class PartError extends Error {
  constructor(readonly status: number) {
    super(`storage: the part was refused (${status || 'no answer'})`);
  }
}

/** A refused link stays refused; the network and a busy storage do not. */
const mayRetry = (e: unknown) => {
  const status = Number((e as { status?: number })?.status ?? 0);
  return !status || status === 429 || status >= 500;
};

const ok = (status: number) => status >= 200 && status < 300;

const byFetch$ = (
  send: BytesFetch,
  part: StorageUploadPart,
  body: Blob,
  headers: Record<string, string>,
): Observable<PartState> =>
  new Observable<PartState>((subscriber) => {
    const stop = new AbortController();
    const sub = defer(() => send(part.url, { method: 'PUT', headers, body, signal: stop.signal }))
      .pipe(
        map((answer) => {
          if (!ok(answer.status)) throw new PartError(answer.status);
          return { number: part.number, sent: part.size, etag: answer.headers.get('etag') ?? '' };
        }),
      )
      .subscribe(subscriber);
    return () => {
      stop.abort();
      sub.unsubscribe();
    };
  });

/** XMLHttpRequest: the only one that tells how much has been sent. */
const byXhr$ = (
  part: StorageUploadPart,
  body: Blob,
  headers: Record<string, string>,
): Observable<PartState> =>
  ajax<string>({
    url: part.url,
    method: 'PUT',
    headers,
    body,
    crossDomain: true,
    responseType: 'text',
    includeUploadProgress: true,
  }).pipe(
    filter(({ type }) => type === 'upload_progress' || type === 'download_load'),
    map((event) =>
      event.type === 'download_load'
        ? // rxjs leaves the end of the header's line on its value
          { number: part.number, sent: part.size, etag: (event.responseHeaders.etag ?? '').trim() }
        : { number: part.number, sent: Math.min(event.loaded, part.size), etag: null },
    ),
  );

/** Sends the bytes of an upload; the last value has the parts. */
export const sendFile = (
  data: Blob | Uint8Array,
  upload: StorageUpload,
  options: SendOptions = {},
): Observable<UploadProgress> =>
  defer(() => {
    const blob = data instanceof Blob ? data : new Blob([data as unknown as ArrayBuffer]);
    const size = upload.parts.reduce((sum, part) => sum + part.size, 0);
    if (blob.size !== size) {
      return throwError(() =>
        sdkError(`storage: this upload is for ${size} bytes, not ${blob.size}`, 'bad-request'),
      );
    }
    const starts = new Map<number, number>();
    upload.parts.reduce((at, part) => {
      starts.set(part.number, at);
      return at + part.size;
    }, 0);
    // a link for a whole file is signed with its type, one for a part is not
    const headers: Record<string, string> =
      upload.parts.length === 1 ? { 'content-type': upload.type } : {};
    const send = options.fetch;
    const part$ = (part: StorageUploadPart) => {
      const at = starts.get(part.number) ?? 0;
      const body = blob.slice(at, at + part.size, '');
      return defer(() =>
        send || typeof XMLHttpRequest === 'undefined'
          ? byFetch$(send ?? (fetch as unknown as BytesFetch), part, body, headers)
          : byXhr$(part, body, headers),
      ).pipe(
        retry({
          count: options.retries ?? 3,
          delay: (e, attempt) => (mayRetry(e) ? timer(1000 * 2 ** (attempt - 1)) : throwError(() => e)),
        }),
      );
    };
    return concat(
      of<PartState | null>(null),
      from(upload.parts).pipe(mergeMap(part$, options.parallel ?? 4)),
    ).pipe(
      scan(
        (states, state) => (state ? new Map(states).set(state.number, state) : states),
        new Map<number, PartState>(),
      ),
      map((states) => {
        const all = [...states.values()];
        const done = all.filter((s) => s.etag !== null);
        return {
          sent: all.reduce((sum, s) => sum + s.sent, 0),
          size,
          parts:
            done.length === upload.parts.length
              ? done
                  .map((s) => ({ number: s.number, etag: s.etag as string }))
                  .sort((a, b) => a.number - b.number)
              : null,
        };
      }),
    );
  });

/** Reads what a link opens: all of it, or its `first` bytes. */
export const readLink = (
  url: string,
  { fetch: get, first }: { fetch?: BytesFetch; first?: number } = {},
): Observable<Uint8Array> =>
  defer(() =>
    (get ?? (fetch as unknown as BytesFetch))(url, {
      method: 'GET',
      ...(first ? { headers: { range: `bytes=0-${first - 1}` } } : {}),
    }),
  ).pipe(
    switchMap((answer) => {
      // an empty file has no first bytes
      if (first && answer.status === 416) return of(new ArrayBuffer(0));
      if (!ok(answer.status)) {
        throw sdkError(`storage: the file did not open (${answer.status})`, 'bad-request', answer.status);
      }
      return answer.arrayBuffer();
    }),
    map((bytes) => new Uint8Array(bytes)),
  );
