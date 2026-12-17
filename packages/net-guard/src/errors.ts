/**
 * Errors. Every message is short and safe to show to the person who typed
 * the URL: it never contains the address a name resolved to, a port that
 * refused, or any other detail of the network behind the guard. The
 * original error, when there is one, is kept on `cause` for server logs.
 */

/** The target is private / internal (an SSRF attempt): a private or
    reserved address, an internal host name, or a name that resolves to one. */
export class AddressRefused extends Error {
  readonly code = 'EPRIVATE' as const;
  constructor(message = 'a private or internal address') {
    super(message);
    this.name = 'AddressRefused';
  }
}

/** Same class under the name the first copies used. */
export { AddressRefused as PrivateTargetRefused };

/** The URL itself is not allowed (scheme, credentials, port, IP literal,
    allow-list, length) - not an attempt to reach the inside. */
export class UrlRefused extends Error {
  readonly code = 'EURL' as const;
  constructor(message: string) {
    super(message);
    this.name = 'UrlRefused';
  }
}

/** A guarded request that failed on the way (DNS, connect, TLS, timeout,
    abort). `code` is the system code (`ENOTFOUND`, `ETIMEDOUT`, ...). */
export class RequestFailed extends Error {
  readonly code: string;
  constructor(message: string, code: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'RequestFailed';
    this.code = code;
  }
}

/** True for an `AddressRefused` from this package or any error with
    `code === 'EPRIVATE'` (e.g. one that crossed a copy of the package). */
export const isAddressRefused = (e: unknown): boolean =>
  !!e && (e as { code?: unknown }).code === 'EPRIVATE';

const SAFE_TEXT: Record<string, string> = {
  ENOTFOUND: 'host not found',
  EAI_AGAIN: 'host not found (DNS did not answer)',
  ENODATA: 'host has no address',
  ECONNREFUSED: 'connection refused',
  ECONNRESET: 'connection reset',
  EPIPE: 'connection closed',
  ETIMEDOUT: 'timed out',
  ESOCKETTIMEDOUT: 'timed out',
  EHOSTUNREACH: 'host unreachable',
  ENETUNREACH: 'network unreachable',
  ABORT_ERR: 'aborted',
  ERR_TLS_CERT_ALTNAME_INVALID: 'TLS certificate does not match the host',
  CERT_HAS_EXPIRED: 'TLS certificate expired',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'TLS certificate is self-signed',
  SELF_SIGNED_CERT_IN_CHAIN: 'TLS certificate is self-signed',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'TLS certificate cannot be verified',
  HPE_INVALID_CONSTANT: 'not an HTTP answer',
  ERR_INVALID_HTTP_RESPONSE: 'not an HTTP answer',
};

/**
 * A guard refusal as it is; any other error as a `RequestFailed` with a
 * short text that names no address or port (`connect ECONNREFUSED
 * 10.0.0.7:5432` becomes `connection refused`).
 */
export function safeError(e: unknown): Error {
  if (e instanceof AddressRefused || e instanceof UrlRefused) return e;
  if (e instanceof RequestFailed) return e;
  const err = e as { code?: unknown; name?: unknown; message?: unknown };
  if (err?.code === 'EPRIVATE') {
    return new AddressRefused();
  }
  if (err?.code === 'EURL') {
    return new UrlRefused(String(err.message ?? 'URL not allowed'));
  }
  const code =
    typeof err?.code === 'string'
      ? err.code
      : err?.name === 'AbortError'
        ? 'ABORT_ERR'
        : err?.name === 'TimeoutError'
          ? 'ETIMEDOUT'
          : 'EREQUEST';
  return new RequestFailed(SAFE_TEXT[code] ?? 'request failed', code, e);
}
