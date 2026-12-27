import { defer, Observable } from 'rxjs';
import { map } from 'rxjs/operators';

import { LambforgeError } from './errors';
import { AttachmentInput, AttachmentUpload } from './types';

/** What the API takes (graphql-server attachment-rules.ts): images, PDF, text. */
export const ACCEPTED_ATTACHMENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
  'application/yaml',
];

/** Sound: only for an audio agent, one file with each message. */
export const ACCEPTED_SOUND_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
];

const MB = 1024 * 1024;
/** The API's limits, to refuse a file before uploading it. */
export const ATTACHMENT_LIMITS = {
  imageBytes: 5 * MB,
  pdfBytes: 10 * MB,
  textBytes: 1 * MB,
  audioBytes: 15 * MB,
  perMessage: 5,
  bytesPerMessage: 15 * MB,
};

/** Browsers often give no type for these: the extension decides. */
const TYPE_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  markdown: 'text/markdown',
  json: 'application/json',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
};

/** A file's type from its name (`notes.md` -> `text/markdown`), or undefined. */
export const attachmentTypeFromName = (name: string): string | undefined =>
  TYPE_BY_EXTENSION[String(name ?? '').split('.').pop()?.toLowerCase() ?? ''];

/** A recorder says `audio/webm;codecs=opus`; the API takes `audio/webm`. */
export const bareType = (type?: string): string | undefined =>
  type?.split(';')[0].trim().toLowerCase() || undefined;

/**
 * Why the API would refuse these files (the `AgentErrorCode`), or null:
 * a type it does not take, a file over its kind's limit, or too many / too
 * much for one message. The server checks again.
 */
export function attachmentsProblem(
  files: { name: string; size: number; type?: string }[],
): 'attachment-invalid' | 'attachment-too-large' | 'attachment-limit' | null {
  if (files.length > ATTACHMENT_LIMITS.perMessage) return 'attachment-limit';
  let total = 0;
  for (const file of files) {
    const type = bareType(file.type) || attachmentTypeFromName(file.name);
    if (!type || ![...ACCEPTED_ATTACHMENT_TYPES, ...ACCEPTED_SOUND_TYPES].includes(type))
      return 'attachment-invalid';
    const max = type.startsWith('image/')
      ? ATTACHMENT_LIMITS.imageBytes
      : type === 'application/pdf'
        ? ATTACHMENT_LIMITS.pdfBytes
        : type.startsWith('audio/')
          ? ATTACHMENT_LIMITS.audioBytes
          : ATTACHMENT_LIMITS.textBytes;
    if (file.size > max) return 'attachment-too-large';
    total += file.size;
  }
  return total > ATTACHMENT_LIMITS.bytesPerMessage ? 'attachment-limit' : null;
}

/** Bytes ready for the upload, with their size and (if known) type. */
export interface AttachmentBytes {
  body: Blob | Uint8Array;
  size: number;
  type?: string;
}

const isBlob = (value: unknown): value is Blob =>
  typeof Blob !== 'undefined' && value instanceof Blob;

/** A base64 string (a `data:` URL is accepted too) as bytes. */
const fromBase64 = (value: string): Uint8Array => {
  const base64 = value.replace(/^data:[^,]*;base64,/, '');
  const B = (globalThis as { Buffer?: { from(s: string, e: string): Uint8Array } })
    .Buffer;
  if (B) return new Uint8Array(B.from(base64, 'base64'));
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export function attachmentBytes(data: AttachmentInput['data']): AttachmentBytes {
  if (isBlob(data)) return { body: data, size: data.size, type: bareType(data.type) };
  if (typeof data === 'string') {
    const body = fromBase64(data);
    const type = data.match(/^data:([^;,]+)[;,]/)?.[1];
    return { body, size: body.byteLength, type };
  }
  if (data instanceof ArrayBuffer) {
    return { body: new Uint8Array(data), size: data.byteLength };
  }
  if (data instanceof Uint8Array) return { body: data, size: data.byteLength };
  throw new LambforgeError(
    'Attachment data must be a Blob, File, ArrayBuffer, Uint8Array / Buffer or base64 string',
    'bad-request',
  );
}

type PutFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: unknown },
) => Promise<{ ok?: boolean; status: number }>;

/**
 * PUT the bytes to the signed URL (straight to storage, not through the
 * API). Emits the upload slot once stored.
 */
export function putAttachment$(
  upload: AttachmentUpload,
  bytes: AttachmentBytes,
  name: string,
  fetchImpl?: PutFetch,
): Observable<AttachmentUpload> {
  return defer(() => {
    const put = fetchImpl ?? (globalThis.fetch as unknown as PutFetch);
    if (!put) throw new LambforgeError('No fetch available', 'network');
    return put(upload.uploadUrl, {
      method: upload.method || 'PUT',
      headers: { 'Content-Type': upload.contentType },
      body: bytes.body,
    });
  }).pipe(
    map((res) => {
      if (res.status < 200 || res.status >= 300) {
        throw new LambforgeError(
          `Uploading ${name} failed (${res.status})`,
          'network',
          res.status,
        );
      }
      return upload;
    }),
  );
}
