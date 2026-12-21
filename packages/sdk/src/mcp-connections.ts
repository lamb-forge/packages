/**
 * `@lambforge/sdk/mcp-connections`: the AI connections of the signed-in
 * person to your app's MCP server on Lambforge - personal access tokens and
 * the OAuth clients they approved (claude.ai, Claude Desktop, Claude Code).
 * Powers an app's "AI connections" page and its `/connect` consent page.
 *
 * Browser-safe: no API key. The person's Firebase ID token (Lambforge Auth,
 * or the accounts project) goes as the `idToken` argument, never as an
 * Authorization header. Approving needs a fresh sign-in with a second
 * factor (refusals `fresh-sign-in`, `two-step`).
 */
import { defer, from, Observable, of, throwError } from 'rxjs';
import { map, switchMap, take } from 'rxjs/operators';

import { DEFAULT_URL, graphqlUrl } from './http';

export type ConnectionScope = 'READ' | 'WRITE';
/** A token's life in days (the only values the platform allows). */
export const CONNECTION_DAYS = [7, 30, 90] as const;
export type ConnectionDays = (typeof CONNECTION_DAYS)[number];
/** Longest token name. */
export const CONNECTION_NAME_MAX = 60;

export interface McpConnection {
  id: string;
  /** PAT = a personal access token, OAUTH = an approved client. */
  kind: 'PAT' | 'OAUTH';
  name: string | null;
  clientName: string | null;
  projectId: string;
  projectName: string | null;
  lambda: string;
  resourceUrl: string | null;
  scope: ConnectionScope;
  prefix: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  active: boolean;
}

export interface McpTokenCreated {
  /** The secret (`lfmp_...`): shown once, never again. */
  token: string;
  connection: McpConnection;
}

export interface McpAuthorizationRequest {
  requestId: string;
  /** What the client says it is - self-declared. */
  clientName: string | null;
  clientId: string | null;
  redirectHost: string | null;
  loopback: boolean;
  projectId: string;
  projectName: string | null;
  projectLogo: string | null;
  lambda: string;
  resourceUrl: string | null;
  scopes: string[];
  /** The client asked for changes too (else read only is the only choice). */
  writeAllowed: boolean;
  expiresAt: string | null;
  status: string | null;
}

/** What a refusal means for the page. */
export type ConnectionProblem =
  | 'fresh-sign-in'
  | 'two-step'
  | 'request-closed'
  | 'off'
  | 'limit'
  | 'invalid-token'
  | 'not-found'
  | 'name'
  | 'days';

const PROBLEM_CODES: ReadonlyArray<readonly [string, ConnectionProblem]> = [
  ['mcp-fresh-sign-in-required', 'fresh-sign-in'],
  ['mcp-two-step-required', 'two-step'],
  ['mcp-request-closed', 'request-closed'],
  ['mcp-connections-off', 'off'],
  ['mcp-token-limit', 'limit'],
  ['mcp-invalid-id-token', 'invalid-token'],
  ['mcp-server-not-found', 'not-found'],
  ['mcp-name-required', 'name'],
  ['mcp-invalid-days', 'days'],
];

/** The problem a platform message carries (null = show the message). */
export const connectionProblem = (message: string | null | undefined): ConnectionProblem | null =>
  PROBLEM_CODES.find(([code]) => (message ?? '').includes(code))?.[1] ?? null;

/** A refusal of the platform: `problem` to switch on, the message as is. */
export class McpConnectionsError extends Error {
  readonly problem: ConnectionProblem | null;
  constructor(message: string) {
    super(message);
    this.name = 'McpConnectionsError';
    this.problem = connectionProblem(message);
  }
}

const CONNECTION_FIELDS = `id kind name clientName projectId projectName lambda resourceUrl scope prefix createdAt expiresAt lastUsedAt lastUsedIp revokedAt revokedReason active`;
const AUTHORIZATION_FIELDS = `requestId clientName clientId redirectHost loopback projectId projectName projectLogo lambda resourceUrl scopes writeAllowed expiresAt status`;

export const MCP_CONNECTION_DOCS = {
  myMcpConnections: `query MyMcpConnections($idToken: String!, $projectId: String, $lambda: String) {
  myMcpConnections(idToken: $idToken, projectId: $projectId, lambda: $lambda) { ${CONNECTION_FIELDS} }
}`,
  createMcpToken: `mutation CreateMcpToken($idToken: String!, $projectId: String!, $lambda: String!, $name: String!, $days: Int!, $scope: String!) {
  createMcpToken(idToken: $idToken, projectId: $projectId, lambda: $lambda, name: $name, days: $days, scope: $scope) { token connection { ${CONNECTION_FIELDS} } }
}`,
  revokeMcpConnection: `mutation RevokeMcpConnection($idToken: String!, $id: String!) {
  revokeMcpConnection(idToken: $idToken, id: $id)
}`,
  revokeAllMcpConnections: `mutation RevokeAllMcpConnections($idToken: String!, $projectId: String, $lambda: String) {
  revokeAllMcpConnections(idToken: $idToken, projectId: $projectId, lambda: $lambda)
}`,
  mcpAuthorizationRequest: `query McpAuthorizationRequest($requestId: String!, $idToken: String) {
  mcpAuthorizationRequest(requestId: $requestId, idToken: $idToken) { ${AUTHORIZATION_FIELDS} }
}`,
  approveMcpAuthorization: `mutation ApproveMcpAuthorization($requestId: String!, $scope: String!, $idToken: String!) {
  approveMcpAuthorization(requestId: $requestId, scope: $scope, idToken: $idToken) { redirectUrl }
}`,
  denyMcpAuthorization: `mutation DenyMcpAuthorization($requestId: String!, $idToken: String!) {
  denyMcpAuthorization(requestId: $requestId, idToken: $idToken) { redirectUrl }
}`,
} as const;
type Field = keyof typeof MCP_CONNECTION_DOCS;

export interface McpConnectionsOptions {
  /** Your MCP server on Lambforge: its project and lambda name. */
  projectId: string;
  lambda: string;
  /** The person's current Firebase ID token (taken once per call). */
  idToken: () => Observable<string> | Promise<string> | string;
  /** default https://api.lambforge.com */
  url?: string;
  fetch?: typeof fetch;
}

export class McpConnectionsApi {
  readonly #options: McpConnectionsOptions;

  constructor(options: McpConnectionsOptions) {
    if (!options?.projectId || !options?.lambda) {
      throw new Error('McpConnectionsApi: projectId and lambda are required');
    }
    if (typeof options.idToken !== 'function') {
      throw new Error('McpConnectionsApi: idToken must be a function returning the current ID token');
    }
    this.#options = options;
  }

  /** This server's connections of the person. */
  list(): Observable<McpConnection[]> {
    return this.#call('myMcpConnections', this.#server());
  }

  createToken(input: { name: string; days: ConnectionDays; scope: ConnectionScope }): Observable<McpTokenCreated> {
    return this.#call('createMcpToken', { ...this.#server(), ...input });
  }

  revoke(id: string): Observable<boolean> {
    return this.#call('revokeMcpConnection', { id });
  }

  /** Every connection of the person to this server; emits how many. */
  revokeAll(): Observable<number> {
    return this.#call('revokeAllMcpConnections', this.#server());
  }

  /** The consent request a client opened (`/connect?request=...`). */
  authorizationRequest(requestId: string): Observable<McpAuthorizationRequest> {
    return this.#call('mcpAuthorizationRequest', { requestId });
  }

  /** Approve; emits where to send the browser back to the client. */
  approve(requestId: string, scope: ConnectionScope): Observable<string> {
    return this.#call<{ redirectUrl: string }>('approveMcpAuthorization', { requestId, scope }).pipe(
      map((r) => r.redirectUrl),
    );
  }

  deny(requestId: string): Observable<string> {
    return this.#call<{ redirectUrl: string }>('denyMcpAuthorization', { requestId }).pipe(map((r) => r.redirectUrl));
  }

  #server() {
    return { projectId: this.#options.projectId, lambda: this.#options.lambda };
  }

  #token$(): Observable<string> {
    return defer(() => {
      const t = this.#options.idToken();
      return typeof t === 'string' ? of(t) : from(t);
    }).pipe(take(1));
  }

  #call<T>(field: Field, variables: Record<string, unknown>): Observable<T> {
    const fetchImpl = this.#options.fetch ?? (globalThis.fetch as typeof fetch);
    return this.#token$().pipe(
      switchMap((idToken) => {
        if (!idToken) return throwError(() => new McpConnectionsError('mcp-invalid-id-token: not signed in'));
        return defer(() =>
          fetchImpl(graphqlUrl(this.#options.url ?? DEFAULT_URL), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ query: MCP_CONNECTION_DOCS[field], variables: { ...variables, idToken } }),
          }),
        );
      }),
      switchMap((res) => defer(() => res.json() as Promise<{ data?: Record<string, unknown> | null; errors?: { message?: string }[] }>)),
      switchMap((body) => {
        const error = body?.errors?.[0]?.message;
        if (error || !body?.data || body.data[field] === undefined) {
          return throwError(() => new McpConnectionsError(error || 'The platform did not answer.'));
        }
        return of(body.data[field] as T);
      }),
    );
  }
}
