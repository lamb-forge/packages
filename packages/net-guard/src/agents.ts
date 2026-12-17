import { Agent as HttpAgent, AgentOptions as HttpAgentOptions } from 'node:http';
import { Agent as HttpsAgent, AgentOptions as HttpsAgentOptions } from 'node:https';
import type { Duplex } from 'node:stream';

import { isIpLiteral, isPrivateAddress } from './address';
import { AddressRefused } from './errors';
import { createPublicOnlyLookup, PublicLookupOptions } from './lookup';

export interface PublicAgentsOptions extends PublicLookupOptions {
  /** Passed to both agents (`keepAlive`, `maxSockets`, `timeout`...).
      `lookup` is always the public-only one. */
  agentOptions?: HttpAgentOptions & HttpsAgentOptions;
}

type ConnectionCallback = (err: Error | null, stream: Duplex) => void;

/* Node skips `lookup` for IP literals, so the agent judges a literal host
   itself before it opens a socket. */
function literalRefusal(
  options: { host?: string | null; hostname?: string | null },
  allow: PublicLookupOptions['allowPrivate'],
): AddressRefused | null {
  const host = String(options.hostname ?? options.host ?? '');
  if (!isIpLiteral(host) || !isPrivateAddress(host)) return null;
  const ip = host.replace(/^\[|\]$/g, '');
  if (allow === true || (typeof allow === 'function' && allow(ip))) return null;
  return new AddressRefused();
}

/**
 * An `http.Agent` and an `https.Agent` that connect only to public
 * addresses: names through the public-only lookup, IP literals checked
 * before the socket opens. For axios (`httpAgent` / `httpsAgent`, also set
 * `proxy: false` and `maxRedirects: 0` - see `publicOnlyAxios`), `got`,
 * `node-fetch`, `http.request({ agent })`...
 */
export function publicOnlyAgents(options: PublicAgentsOptions = {}): {
  httpAgent: HttpAgent;
  httpsAgent: HttpsAgent;
} {
  const lookup = createPublicOnlyLookup(options);
  const allow = options.allowPrivate;
  const base = { ...(options.agentOptions ?? {}), lookup: lookup as never };

  class PublicHttpAgent extends HttpAgent {
    createConnection(
      opts: never,
      callback?: ConnectionCallback,
    ): Duplex | null | undefined {
      const refusal = literalRefusal(opts, allow);
      if (refusal) {
        callback?.(refusal, undefined as unknown as Duplex);
        return undefined;
      }
      return super.createConnection(opts, callback);
    }
  }
  class PublicHttpsAgent extends HttpsAgent {
    createConnection(
      opts: never,
      callback?: ConnectionCallback,
    ): Duplex | null | undefined {
      const refusal = literalRefusal(opts, allow);
      if (refusal) {
        callback?.(refusal, undefined as unknown as Duplex);
        return undefined;
      }
      return super.createConnection(opts, callback);
    }
  }
  return {
    httpAgent: new PublicHttpAgent(base),
    httpsAgent: new PublicHttpsAgent(base),
  };
}

export interface PublicAxiosOptions extends PublicAgentsOptions {
  /** Largest request and response body. Default 5 MiB. */
  maxBytes?: number;
}

/**
 * axios request options for a URL a caller typed: public-only agents, no
 * redirects (a redirect could point inside), a capped body, no proxy from
 * the environment. Plain object - no axios dependency:
 * `axios.post(url, body, { ...publicOnlyAxios(), timeout: 10_000 })`.
 * Check the URL with `urlRefusal` first for a readable reason.
 */
export function publicOnlyAxios(options: PublicAxiosOptions = {}) {
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  return {
    ...publicOnlyAgents(options),
    maxRedirects: 0,
    maxContentLength: maxBytes,
    maxBodyLength: maxBytes,
    proxy: false as const,
  };
}
