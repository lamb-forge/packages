import { AgentErrorCode, ERROR_HINTS, LambforgeError } from '@lambforge/agents';

/**
 * The same error class as `@lambforge/agents` (one `instanceof` for both
 * packages): `code` to switch on, `hint` = one sentence what to do.
 */
export { LambforgeError };

/** Why a call was refused - the codes of `@lambforge/agents`. */
export type SdkErrorCode = AgentErrorCode;

/**
 * The hints of `@lambforge/agents`, with the key-related ones pointing at
 * project API keys (Project -> API keys) instead of agent keys.
 */
export const SDK_ERROR_HINTS: Record<SdkErrorCode, string> = {
  ...ERROR_HINTS,
  unauthorized:
    'The API key was refused - send the lfk_ key shown once when it was created (Project -> API keys) and check it is not revoked or expired.',
  'scope-missing':
    'Add the scope to this API key in the dashboard (Project -> API keys) or create a key with it: gcli token:create --scope <scope>.',
  'wrong-key-kind':
    'Use a secret API key (lfk_, Project -> API keys) on your server - publishable lfp_ keys are for browsers only.',
  'wrong-project':
    'The key belongs to another project - leave out the projectId option (the key knows its project) or use a key of this project.',
  'unknown-agent':
    "No such agent for this key - check the agent id or name (lf.agents.list()) and the key's agents limit (Project -> API keys).",
  'pass-agent-id':
    'This key is limited to some agents - pass agentId (one of its agents) with the call.',
  'budget-reached':
    'A customer budget is used up - raise it with lf.ai.budgets.set (or AI -> Budgets in the dashboard), or wait for the next day / month.',
  'session-expired':
    'The session ended - mint a new one on your server with lf.agents.sessions.create.',
};

/** The hint for a code (one sentence: what to do). */
export const hintFor = (code: SdkErrorCode | string): string | undefined =>
  SDK_ERROR_HINTS[code as SdkErrorCode];

/** A LambforgeError with the sdk's hint (a server hint wins). */
export const sdkError = (
  message: string,
  code: SdkErrorCode,
  status?: number,
  hint?: string,
): LambforgeError => new LambforgeError(message, code, status, hint ?? SDK_ERROR_HINTS[code]);

/** `key: ...` (API keys, plan 68) and `agent-key: ...` refusals -> their codes. */
const KEY_REFUSALS: Array<[RegExp, SdkErrorCode]> = [
  [/lacks (the|one of the) scope/i, 'scope-missing'],
  [/needs a (secret|publishable)|not an agent key|not a project key/i, 'wrong-key-kind'],
  [/another project/i, 'wrong-project'],
  [/unknown agent/i, 'unknown-agent'],
  [/origin not allowed/i, 'origin-not-allowed'],
  [/pass agentId/i, 'pass-agent-id'],
];

/** Codes the server sends as a `<code>: message` prefix. */
const CLIENT_ONLY: SdkErrorCode[] = ['unauthorized', 'bad-request', 'network'];
const KEY_CODES = new Set(KEY_REFUSALS.map(([, code]) => code));
const SERVER_CODES = new Set(
  (Object.keys(ERROR_HINTS) as SdkErrorCode[]).filter(
    (c) => !CLIENT_ONLY.includes(c) && !KEY_CODES.has(c),
  ),
);

interface GraphQLErrorLike {
  message?: string;
  extensions?: { code?: string; hint?: string };
}

/** The first GraphQL error as a LambforgeError with a usable code. */
export function errorFromGraphQL(
  errors: GraphQLErrorLike[],
  status?: number,
): LambforgeError {
  const first = errors?.[0] ?? {};
  const message = String(first.message ?? 'Request failed');
  const make = (code: SdkErrorCode) => sdkError(message, code, status, first.extensions?.hint);
  if (/^(agent-)?key:/.test(message)) {
    const hit = KEY_REFUSALS.find(([re]) => re.test(message));
    return make(hit ? hit[1] : 'bad-request');
  }
  const prefix = message.match(/^([a-z-]+):/)?.[1] as SdkErrorCode | undefined;
  if (prefix && SERVER_CODES.has(prefix)) return make(prefix);
  if (message === 'session-expired') return make('session-expired');
  if (
    first.extensions?.code === 'UNAUTHENTICATED' ||
    /not authorized|unauthorized|invalid sign-in token/i.test(message)
  ) {
    return make('unauthorized');
  }
  return make('bad-request');
}
