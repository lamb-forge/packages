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
  /** the project's plan has no audio agents */
  | 'audio-off'
  /** the month's minutes of sound are used up */
  | 'audio-cap-reached'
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
  | 'attachment-not-uploaded'
  // plan 67
  /** one of your budgets (a visitor's, a tag's or the default) is used up */
  | 'budget-reached'
  /** the answer did not match the `output` JSON Schema (after one repair) */
  | 'output-invalid'
  /** a session tag or option was refused (it may only narrow the agent) */
  | 'session-option-refused'
  /** a webhook request failed verification (`verifyWebhook`) */
  | 'webhook-invalid'
  // agent key refusals (`agent-key: ...`)
  /** the key lacks the scope this call needs */
  | 'scope-missing'
  /** a publishable key where a secret one is needed, or the other way round */
  | 'wrong-key-kind'
  /** the key belongs to another project */
  | 'wrong-project'
  /** no such agent in the project (or not one the key may use) */
  | 'unknown-agent'
  /** a publishable key used from a site it does not list */
  | 'origin-not-allowed'
  /** a key limited to some agents must name the agent (`agentId`) */
  | 'pass-agent-id';

const SERVER_CODES: AgentErrorCode[] = [
  'embeddings-off',
  'embeddings-cap-reached',
  'audio-off',
  'audio-cap-reached',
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
  'budget-reached',
  'output-invalid',
  'session-option-refused',
  'webhook-invalid',
];

/** One sentence per code: what to do about it. */
export const ERROR_HINTS: Record<AgentErrorCode, string> = {
  'limit-reached':
    'The conversation reached the agent\'s message limit - start a new conversation (or raise "Messages per conversation" in the agent\'s Publish settings).',
  'cap-reached':
    "The project's AI spend cap for the day or month is reached - raise it in the dashboard (Usage) or wait for the next day / month.",
  'agent-unavailable':
    'The agent is not published or not active - publish it in the dashboard (Agents -> the agent -> Publish) and check the session lists it.',
  'session-expired':
    'The session ended - mint a new one on your server with lf.sessions.create (AgentClient does this once by itself).',
  'credential-expired':
    "The visitor's own sign-in token expired - sign the visitor in again and send the fresh token.",
  aborted: 'The answer was stopped - send the message again if you still need it.',
  timeout:
    'The answer took longer than the agent allows - ask something smaller or raise "Seconds for one answer" in the agent\'s Publish settings.',
  'embeddings-off':
    "The project's plan has no Embeddings API - choose a plan with it in the dashboard (Billing).",
  'embeddings-cap-reached':
    "This month's embedding tokens are used up - wait for the next month or choose a bigger plan.",
  'audio-off':
    "The project's plan has no audio agents - choose a plan with them in the dashboard (Billing).",
  'audio-cap-reached':
    "This month's minutes of sound are used up - wait for the next month or choose a bigger plan.",
  internal: 'Lambforge failed on its side - try again; if it keeps failing, contact support with the time of the call.',
  unauthorized:
    'The key or session was refused - check you send the right key (lfk_ on servers, a session token in browsers) and that it is not revoked.',
  'bad-request':
    'The request was refused as sent - read the message, fix the arguments and try again.',
  network: 'Lambforge could not be reached - check the connection and the `url` option, then try again.',
  'attachments-off':
    'The agent does not take files - turn on "Visitors may attach files" in the agent\'s Publish settings.',
  'attachments-unsupported':
    "The agent's model cannot read this kind of file - send another kind or pick a model that reads it.",
  'attachment-invalid': 'Only images, PDF and text files can be attached (sound to an audio agent) - convert the file first.',
  'attachment-too-large': 'The file is too large (images 5 MB, PDF 10 MB, text 1 MB, sound 15 MB) - send a smaller one.',
  'attachment-limit': 'At most 5 files and 15 MB go with one message - send the rest with another message.',
  'attachment-missing': 'An uploaded file was not found - upload it again (uploadAttachment) and send its new id.',
  'attachment-not-uploaded': 'A file slot was never filled - upload the bytes before sending its id.',
  'budget-reached':
    'A customer budget is used up - raise it with lf.budgets.set (or Agents -> Budgets in the dashboard), or wait for the next day / month.',
  'output-invalid':
    'The answer did not match your `output` JSON Schema - simplify the schema or say more in the message about the shape you want.',
  'session-option-refused':
    "A session tag or option was refused - options may only narrow the agent (models from the agent's session models, at most 5 tags); fix the value named in the message.",
  'webhook-invalid':
    'The webhook request did not verify - pass the raw request body (not parsed JSON), all headers and the secret of THIS webhook, and check the server clock.',
  'scope-missing':
    'Add the scope to this key in the dashboard (Agents -> Keys) or with gcli agent:key:update <id> --add-scope <scope>.',
  'wrong-key-kind':
    'Use the other kind of key: a secret lfk_ key on your server, a publishable lfp_ key in a browser.',
  'wrong-project':
    'The key belongs to another project - pass the projectId the key was created in, or create a key in this project.',
  'unknown-agent':
    'No such agent for this key - check the agent id or name (lf.agents.list()) and that the key may use it (Agents -> Keys).',
  'origin-not-allowed':
    "Add this site's origin (e.g. https://app.example.com) to the publishable key's allowed origins in the dashboard (Agents -> Keys).",
  'pass-agent-id':
    'This key is limited to some agents - pass agentId (one of its agents) with the call.',
};

/** The hint for a code (one sentence: what to do). */
export const hintFor = (code: AgentErrorCode | string): string | undefined =>
  ERROR_HINTS[code as AgentErrorCode];

export class LambforgeError extends Error {
  /** one sentence: what to do about it */
  readonly hint?: string;

  constructor(
    message: string,
    readonly code: AgentErrorCode,
    readonly status?: number,
    hint?: string,
  ) {
    super(message);
    this.name = 'LambforgeError';
    this.hint = hint ?? ERROR_HINTS[code];
  }
}

/** `agent-key: <message>` refusals -> their own codes (else bad-request). */
const KEY_REFUSALS: Array<[RegExp, AgentErrorCode]> = [
  [/lacks the scope/i, 'scope-missing'],
  [/needs a (secret|publishable)|not an agent key/i, 'wrong-key-kind'],
  [/another project/i, 'wrong-project'],
  [/unknown agent/i, 'unknown-agent'],
  [/origin not allowed/i, 'origin-not-allowed'],
  [/pass agentId/i, 'pass-agent-id'],
];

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
  const serverHint = first.extensions?.hint;
  const make = (code: AgentErrorCode) => new LambforgeError(message, code, status, serverHint);
  if (message.startsWith('agent-key:')) {
    const hit = KEY_REFUSALS.find(([re]) => re.test(message));
    return make(hit ? hit[1] : 'bad-request');
  }
  const prefix = message.match(/^([a-z-]+):/)?.[1] as AgentErrorCode | undefined;
  if (prefix && SERVER_CODES.includes(prefix)) return make(prefix);
  if (message === 'session-expired') return make('session-expired');
  if (
    first.extensions?.code === 'UNAUTHENTICATED' ||
    /not authorized|unauthorized|invalid sign-in token/i.test(message)
  ) {
    return make('unauthorized');
  }
  return make('bad-request');
}
