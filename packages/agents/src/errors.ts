/** Why a call or a run was refused - stable codes a UI can switch on. */
export type AgentErrorCode =
  | 'limit-reached'
  | 'cap-reached'
  | 'agent-unavailable'
  | 'session-expired'
  | 'credential-expired'
  | 'aborted'
  /** the answer took longer than the agent's runTimeoutSeconds */
  | 'timeout'
  /** the project's plan has no Embeddings API */
  | 'embeddings-off'
  /** the month's embedding tokens are used up */
  | 'embeddings-cap-reached'
  | 'internal'
  | 'unauthorized'
  | 'bad-request'
  | 'network'
  // files sent with a message
  | 'attachments-off'
  | 'attachments-unsupported'
  | 'attachment-invalid'
  | 'attachment-too-large'
  | 'attachment-limit'
  | 'attachment-missing'
  | 'attachment-not-uploaded';

const SERVER_CODES: AgentErrorCode[] = [
  'embeddings-off',
  'embeddings-cap-reached',
  'limit-reached',
  'cap-reached',
  'agent-unavailable',
  'session-expired',
  'credential-expired',
  'aborted',
  'timeout',
  'internal',
  'attachments-off',
  'attachments-unsupported',
  'attachment-invalid',
  'attachment-too-large',
  'attachment-limit',
  'attachment-missing',
  'attachment-not-uploaded',
];

export class LambforgeError extends Error {
  constructor(
    message: string,
    readonly code: AgentErrorCode,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LambforgeError';
  }
}

interface GraphQLErrorLike {
  message?: string;
  extensions?: { code?: string };
}

/** The first GraphQL error as a LambforgeError with a usable code. */
export function errorFromGraphQL(
  errors: GraphQLErrorLike[],
  status?: number,
): LambforgeError {
  const first = errors?.[0] ?? {};
  const message = String(first.message ?? 'Request failed');
  const prefix = message.match(/^([a-z-]+):/)?.[1] as AgentErrorCode | undefined;
  if (prefix && SERVER_CODES.includes(prefix)) {
    return new LambforgeError(message, prefix, status);
  }
  if (message === 'session-expired') {
    return new LambforgeError(message, 'session-expired', status);
  }
  if (
    first.extensions?.code === 'UNAUTHENTICATED' ||
    /not authorized|unauthorized|invalid sign-in token/i.test(message)
  ) {
    return new LambforgeError(message, 'unauthorized', status);
  }
  return new LambforgeError(message, 'bad-request', status);
}
