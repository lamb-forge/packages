import { AgentErrorCode } from './errors';

export interface EmbedAgent {
  id: string;
  name: string;
  description?: string | null;
  welcome?: string | null;
  suggestions?: string[] | null;
  /** visitors may attach files (`send(text, { attachments })`) */
  allowAttachments?: boolean | null;
  /** visitors may rate answers (`conversation.rate(...)`) */
  allowFeedback?: boolean | null;
}

export interface SessionToken {
  token: string;
  /** ISO time; renewed shortly before */
  expiresAt?: string | null;
  agents?: EmbedAgent[] | null;
}

export interface AgentToolCall {
  name?: string | null;
  status?: string | null;
}

/** A file sent with a visitor's message. */
export interface MessageAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

/**
 * A file to send with a message: images (PNG, JPEG, WebP, GIF; 5 MB),
 * PDF (10 MB), text / CSV / Markdown / JSON (1 MB) - at most 5 files and
 * 15 MB a message. The agent must allow attachments and its model must
 * read the kind (an `attachments-unsupported` error says when not).
 */
export interface AttachmentInput {
  name: string;
  /** required unless `data` is a Blob / File that has a type */
  mimeType?: string;
  /** the bytes: a Blob / File (browser), a Buffer / Uint8Array /
      ArrayBuffer (Node and browser) or a base64 string */
  data: Blob | ArrayBuffer | Uint8Array | string;
}

/** A signed upload slot (createAgentAttachmentUpload). */
export interface AttachmentUpload {
  id: string;
  uploadUrl: string;
  method: string;
  contentType: string;
  expiresAt: string;
  maxBytes: number;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** user messages: the files sent with it */
  attachments?: MessageAttachment[] | null;
  toolCalls?: AgentToolCall[] | null;
  /** assistant messages: the visitor's rating, if any */
  feedback?: MessageFeedback | null;
  /** assistant messages sent with `send(text, { output })`: the answer as
      JSON matching your schema (validated by the server) */
  data?: unknown;
  createdAt?: string | null;
}

export type FeedbackRating = 'up' | 'down';

export interface MessageFeedback {
  rating: FeedbackRating;
  /** thumbs down only */
  comment?: string | null;
}

/**
 * `chat` = the visitor's own chat (what a widget resumes); `task` = started
 * by your page code (e.g. "read this document"), never shown in the chat.
 */
export type ConversationKind = 'chat' | 'task';

export interface ConversationSummary {
  id: string;
  agentId: string;
  kind?: ConversationKind | null;
  title?: string | null;
  messageCount?: number | null;
  /** pass to `events(afterSeq)` to resume */
  lastSeq?: number | null;
  answering?: boolean | null;
  lastMessageAt?: string | null;
  createdAt?: string | null;
}

export interface ConversationDetail extends ConversationSummary {
  messages: AgentMessage[];
}

interface EventBase {
  conversationId: string;
  seq: number;
  runId?: string | null;
  createdAt?: string | null;
}

export type AgentEvent =
  | (EventBase & { type: 'message'; data: AgentMessage })
  | (EventBase & { type: 'run-started'; data: { agent?: string } })
  | (EventBase & {
      type: 'done';
      data: {
        usage?: { totalTokens?: number };
        /** the dashboard preview only: what this answer cost */
        cost?: AnswerCost | null;
      };
    })
  | (EventBase & {
      type: 'error';
      /** `hint`: one sentence saying what to do (the run codes) */
      data: { code: AgentErrorCode; message: string; hint?: string | null };
    })
  /**
   * The answer while the model writes it: `text` is the WHOLE text of the
   * segment so far (replace, don't append). A higher `segment` starts over
   * (tools ran in between). Live only - never stored, never in catch-up,
   * `seq` is 0. The `message` event that follows is the answer.
   */
  | (EventBase & { type: 'delta'; data: { segment: number; text: string } })
  /**
   * The agent started a tool call (step 1, 2, ...): show progress under
   * "thinking". `tool` is the tool's name only when the agent shows tool
   * details, else null. Live only like `delta` (seq 0, no catch-up).
   */
  | (EventBase & { type: 'step'; data: { step: number; tool: string | null } });

/** What one answer cost (the `done` event of a dashboard preview session). */
export interface AnswerCost {
  /** charged, in `currency` (0 inside the plan's included tokens) */
  costAmount: number;
  /** at the model's list price */
  listCostAmount: number;
  currency: string;
  totalTokens: number;
  /** the model that answered */
  model: string;
  /** the agent's fallback model answered (the primary failed) */
  fallbackUsed?: boolean | null;
}

/** `send(text, options)` */
export interface SendOptions {
  credential?: string;
  /** files to upload and send with the message (in this order) */
  attachments?: AttachmentInput[];
  /** files already uploaded with `client.uploadAttachment` */
  attachmentIds?: string[];
  /**
   * A JSON Schema (root `type: 'object'`, at most 16 KB): the answer comes
   * as JSON matching it - the `message` event's `data`. The server checks
   * it, repairs once, else an `error` event `output-invalid`.
   */
  output?: Record<string, unknown>;
}

export interface SentMessage {
  conversationId: string;
  runId: string;
  seq: number;
}

export type AgentIdentityMode = 'auto' | 'signed' | 'forward';

export interface AgentEmbedSettings {
  published?: boolean;
  identity?: AgentIdentityMode;
  allowedOrigins?: string[];
  welcome?: string;
  suggestions?: string[];
  showToolDetails?: boolean;
  maxMessagesPerConversation?: number;
  /** longest visitor message in characters (capped by the plan and model) */
  maxMessageLength?: number;
  /** visitors may send files with a message */
  allowAttachments?: boolean;
  /** visitors may rate answers; default on */
  allowFeedback?: boolean;
  /** tool calls for one answer (empty = 12, at most 50); then it answers
      with what it has */
  maxToolCalls?: number;
  /** seconds for one answer (empty = 120, 15-300); then error `timeout` */
  runTimeoutSeconds?: number;
  retentionDays?: number;
  /** false = no live answer text (`delta` events); default true (dashboard only) */
  liveAnswer?: boolean;
  /** models a session may pick with `options.model` (dashboard only) */
  sessionModels?: string[];
  /** `{{name}}` placeholders in the instructions a session can fill (dashboard only) */
  variables?: AgentInstructionVariable[];
}

export interface AgentInstructionVariable {
  name: string;
  description?: string | null;
  /** used when the session gives no value */
  default?: string | null;
}

/** An A/B test of two instruction versions (sticky per conversation). */
export interface AgentExperiment {
  active?: boolean | null;
  versionB?: number | null;
  /** % of new conversations that get version B (1-99) */
  split?: number | null;
  startedAt?: string | null;
}

export interface ProjectAgent {
  id: string;
  name: string;
  type: string;
  description?: string | null;
  instructions?: string | null;
  tools?: string[] | null;
  isActive?: boolean | null;
  modelName?: string | null;
  /** used once when the primary model fails with a provider error */
  fallbackModelName?: string | null;
  /** the current instruction version */
  instructionVersion?: number | null;
  experiment?: AgentExperiment | null;
  mcpLambdaId?: string | null;
  mcpLambdaName?: string | null;
  embed?: (AgentEmbedSettings & { publishedAt?: string | null }) | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CreateAgentInput {
  name: string;
  /** slug, unique in the project (e.g. SUPPORT) */
  type: string;
  instructions: string;
  description?: string;
  /** the tools visitors may use - required to publish */
  tools?: string[];
  isActive?: boolean;
  modelName?: string;
  /** the project's MCP-server lambda the agent uses */
  mcpLambdaId?: string;
}

/** What a key may change after creation (the rest is set in the dashboard). */
export type UpdateAgentInput = Partial<
  Pick<CreateAgentInput, 'instructions' | 'tools' | 'description' | 'isActive'>
>;

export interface CreateSessionInput {
  /** your user's stable id - conversations belong to it */
  subject: string;
  /** agent ids or names (default: every published agent the key allows) */
  agents?: string[];
  /** small facts signed into what the agent's MCP server receives */
  claims?: Record<string, unknown>;
  /** 300..3600, default 3600 */
  ttlSeconds?: number;
  /** pin the session to one site (e.g. https://app.example.com) */
  origin?: string;
  /**
   * Up to 5 tags (key `^[a-zA-Z][a-zA-Z0-9_]{0,31}$`, value 1-64
   * characters; keys starting with `$` are Lambforge's): copied to every
   * conversation of the session - group usage by them, budget them.
   */
  tags?: Record<string, string>;
  /** narrow the agent for this session (never widens it) */
  options?: AgentSessionOptions;
}

/** Per-session overrides: they only narrow what the agent may do. */
export interface AgentSessionOptions {
  /** one of the agent's session models (Publish -> Session options) */
  model?: string;
  /** keep only these of the agent's tools */
  allowTools?: string[];
  /** drop these tools */
  denyTools?: string[];
  /** at most the agent's own limit */
  maxAnswerTokens?: number;
  /** false = no files in this session (true never turns them on) */
  attachments?: boolean;
  /** false = no thumbs in this session */
  feedback?: boolean;
  /** false = no live answer text (`delta` events) */
  liveAnswer?: boolean;
  /** values for the agent's declared `{{name}}` variables (<= 1000 characters each) */
  variables?: Record<string, string>;
  /** pin an instruction version (testing) */
  instructionVersion?: number;
}

// ------------------------------------------------ skills and knowledge (S3)

/** A project skill: instructions an agent loads when a question needs them. */
export interface ProjectSkill {
  id: string;
  projectId?: string | null;
  /** kebab-case id the agent loads it by */
  name: string;
  title?: string | null;
  /** when to use it - the only part an `auto` agent always sees */
  description?: string | null;
  /** markdown body */
  instructions?: string | null;
  examples?: string[] | null;
  /** `auto` for every agent of the project unless the agent opts out */
  projectDefault?: boolean | null;
  /** knowledge collections searchable while the skill is active */
  knowledge?: string[] | null;
  version?: number | null;
  usedBy?: number | null;
  updatedAt?: string | null;
}

export interface SkillInput {
  /** empty = made from the title; never renamed after creation */
  name?: string;
  title?: string;
  description?: string;
  instructions?: string;
  examples?: string[];
  projectDefault?: boolean;
  knowledge?: string[];
}

/** `always` = in the agent's instructions from the start; `auto` = loaded when needed. */
export interface AgentSkillInput {
  skillId: string;
  mode?: 'always' | 'auto';
}

export interface KnowledgeCollection {
  id: string;
  /** kebab-case id, never renamed; `default` = the project memory */
  name: string;
  title?: string | null;
  description?: string | null;
  builtIn?: boolean | null;
  items?: number | null;
  usedByAgents?: number | null;
  usedBySkills?: number | null;
  updatedAt?: string | null;
}

export interface KnowledgeCollectionInput {
  name?: string;
  title?: string;
  description?: string;
}

export interface KnowledgeItem {
  id: string;
  collection: string;
  title: string;
  text: string;
  label?: string | null;
  updatedAt?: string | null;
}

/** Up to 8 KB of text, a title up to 200 characters (empty = the first line). */
export interface KnowledgeItemInput {
  title?: string;
  text: string;
}

export interface KnowledgeHit {
  id: string;
  collection: string;
  title: string;
  text: string;
  /** cosine distance: smaller = closer */
  score: number;
}

/** What `knowledge.sync` changed (items are matched by title). */
export interface KnowledgeSyncResult {
  added: number;
  /** text changed: re-embedded */
  updated: number;
  removed: number;
  /** same text: not re-embedded, no cost */
  unchanged: number;
}

/** `lf.embeddings.create` options (all optional). */
export interface EmbeddingOptions {
  /** `document` (default: something you store) or `query` (a search) */
  kind?: 'document' | 'query';
  /** `qwen/qwen3-embedding-8b` (default, never changes) or `qwen/qwen3-embedding-4b` */
  model?: string;
  /** vector size, default 1024 */
  dimensions?: number;
  /** `query` only: what the search is for (a neutral default) */
  instruction?: string;
}

export interface EmbeddingsResult {
  /** store it with the vectors and pass it again */
  model: string;
  dimensions: number;
  /** one per text, in order */
  vectors: number[][];
  /** billed as the project's AI usage */
  tokens: number;
}

/** `lf.usage.get()`: which usage to read. Default the last 30 UTC days. */
export interface UsageOptions {
  /** only this agent (required for a key limited to some agents) */
  agentId?: string;
  /** only this visitor: the exact `subject` you create its sessions with */
  subject?: string;
  /** last N UTC days, today included: 1-400 (the ledger keeps 400 days) */
  days?: number;
  /** first day `YYYY-MM-DD` (UTC); replaces `days` */
  from?: string;
  /** last day `YYYY-MM-DD` (UTC), default today */
  to?: string;
  /** only conversations with this session tag: `"key=value"` (then
      `subjects` is empty) */
  tag?: string;
  /** adds `tags`: the top 50 values of this tag key by cost */
  groupByTag?: string;
  /** every day of the window in `days`, zeros included (for charts) */
  fillDays?: boolean;
}

/** `lf.usage.csv()`: the rows to export. */
export type UsageCsvGroupBy =
  | 'day'
  | 'model'
  | 'agent'
  | 'subject'
  | 'conversation'
  | `tag:${string}`;

export interface UsageCsvOptions extends Omit<UsageOptions, 'groupByTag' | 'fillDays'> {
  /** one row per day, model, agent, subject, conversation or tag value */
  groupBy: UsageCsvGroupBy;
}

/** `lf.usage.conversations()`: newest first, a page at a time. */
export interface ConversationUsageOptions {
  agentId?: string;
  subject?: string;
  /** `"key=value"` */
  tag?: string;
  from?: string;
  to?: string;
  /** 1-100, default 25 */
  limit?: number;
  /** `nextCursor` of the page before */
  after?: string;
}

/** What one conversation cost. */
export interface ConversationUsage {
  id: string;
  agentId: string;
  subject?: string | null;
  tags?: Record<string, string> | null;
  title?: string | null;
  kind?: ConversationKind | null;
  instructionVersion?: number | null;
  messageCount?: number | null;
  /** the models that answered */
  models?: string[] | null;
  createdAt?: string | null;
  lastMessageAt?: string | null;
  usage?: UsageTotals | null;
}

export interface Page<T> {
  items: T[];
  /** pass as `after` for the next page; null = the last page */
  nextCursor?: string | null;
}

export interface UsageTotals {
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  /** prompt tokens the model provider served from its cache */
  cachedTokens: number;
  /** what it cost you, in `currency` (0 inside the plan's included tokens) */
  costAmount: number;
  /** at the model's list price - what the spend caps count */
  listCostAmount: number;
  /** conversations started (counted on the day they started) */
  conversations: number;
  /** model calls (one answer can take several) */
  requests: number;
}

export interface UsageSpendWindow {
  spent: number;
  /** runs still answering */
  reserved: number;
  /** -1 = no cap, 0 = none allowed */
  cap: number;
}

export interface UsageFeedback {
  up: number;
  down: number;
  /** share of thumbs up 0-1, null without ratings */
  satisfaction: number | null;
}

export interface AgentUsageReport {
  /** first and last day of the window (UTC, YYYY-MM-DD) */
  from: string;
  to: string;
  /** ISO 4217 currency of every amount, e.g. EUR */
  currency: string;
  totals: UsageTotals;
  /** one row per day that had usage, oldest first */
  days: Array<UsageTotals & { date: string }>;
  /** most expensive first */
  agents: Array<UsageTotals & { agentId: string; name?: string | null; modelName?: string | null }>;
  models: Array<UsageTotals & { modelName: string }>;
  /** the 10 most expensive visitors */
  subjects: Array<UsageTotals & { subject: string }>;
  /** with `groupByTag`: the top 50 values of that tag by cost */
  tags?: Array<UsageTotals & { key: string; value: string }> | null;
  /** the project's spend this month and today against its plan's caps */
  month: UsageSpendWindow;
  today: UsageSpendWindow;
  subjectDailyCap: number;
  /** tokens a month the plan includes (-1 = all) and used this month */
  includedTokensPerMonth: number;
  monthTokens: number;
  feedback: UsageFeedback;
  feedbackByAgent: Array<UsageFeedback & { agentId: string; name?: string | null }>;
}

// ----------------------------------------------------------- budgets (E)

/**
 * A customer budget, at the model's list price in the project's currency:
 * `default` = every visitor, `subject` = one visitor (replaces the default
 * for them), `tag` = one budget shared by every conversation with the tag.
 */
export interface AgentBudget {
  id: string;
  scope: 'default' | 'subject' | 'tag';
  subject?: string | null;
  tagKey?: string | null;
  tagValue?: string | null;
  /** null = no limit */
  daily?: number | null;
  monthly?: number | null;
  updatedAt?: string | null;
}

/** Upserted by scope + target; null = no limit, >= 0. */
export interface AgentBudgetInput {
  scope: 'default' | 'subject' | 'tag';
  subject?: string;
  tagKey?: string;
  tagValue?: string;
  daily?: number | null;
  monthly?: number | null;
}

export interface AgentBudgetWindow {
  scope: string;
  /** the visitor or `key=value` */
  target: string;
  /** `day` or `month` */
  period: string;
  spent: number;
  reserved: number;
  cap: number;
  remaining: number;
}

export interface AgentBudgetStatus {
  currency: string;
  windows: AgentBudgetWindow[];
}

// ---------------------------------------------------------- webhooks (F)

export type WebhookEventType =
  | 'answer.finished'
  | 'answer.failed'
  | 'conversation.started'
  | 'spend.warning'
  | 'budget.warning'
  | 'budget.reached'
  | 'webhook.test';

export interface AgentWebhookInput {
  name?: string;
  /** public https only */
  url?: string;
  events?: WebhookEventType[];
  /** only these agents (empty = all) */
  agentIds?: string[];
  /** answer.finished carries the answer's text */
  includeText?: boolean;
  active?: boolean;
  /** the project's lambda the url belongs to (shown in the list) */
  targetLambda?: string | null;
  /**
   * Where it sends (set when creating, never changes): `url` (default) gets
   * the signed JSON envelope; `slack` / `mattermost` get the app's own
   * message - `url` is then the channel's incoming webhook address.
   */
  kind?: WebhookKind;
  /** integrations only (kind slack / mattermost) */
  options?: IntegrationOptions;
}

/** `url` = signed JSON (default); the rest are chat integrations. */
export type WebhookKind = 'url' | 'slack' | 'mattermost';

export interface IntegrationOptions {
  /** detailed (default): title, fields, link; compact: one line */
  style?: 'compact' | 'detailed';
  /** who is pinged on critical events (failures, outages); default none */
  mention?: 'none' | 'here' | 'channel';
}

export interface AgentWebhookDelivery {
  id: string;
  webhookId?: string | null;
  eventId?: string | null;
  event?: WebhookEventType | string | null;
  status?: 'pending' | 'delivered' | 'failed' | null;
  attempts?: number | null;
  /** the HTTP status your endpoint answered */
  lastStatus?: number | null;
  lastError?: string | null;
  durationMs?: number | null;
  createdAt?: string | null;
  deliveredAt?: string | null;
  nextAttemptAt?: string | null;
  payload?: unknown;
}

export interface AgentWebhook {
  id: string;
  name?: string | null;
  /** for an integration only its masked form - the address is a credential */
  url: string;
  kind?: WebhookKind | null;
  options?: IntegrationOptions | null;
  targetLambda?: string | null;
  /** 10 failures in a row: new deliveries wait, one probe every 5 minutes */
  breakerOpen?: boolean | null;
  events?: string[] | null;
  agentIds?: string[] | null;
  includeText?: boolean | null;
  active?: boolean | null;
  /** the first characters of the secret, to tell secrets apart */
  secretPrefix?: string | null;
  /** failures in a row; at 50 the webhook turns itself off */
  failureCount?: number | null;
  disabledReason?: string | null;
  lastDelivery?: AgentWebhookDelivery | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** `secret` (`whsec_...`) is shown only now - keep it for verifyWebhook. */
export interface CreatedAgentWebhook {
  secret: string;
  webhook: AgentWebhook;
}

export interface WebhookDeliveryOptions {
  webhookId?: string;
  limit?: number;
  after?: string;
}

export interface WebhookTokenUsage {
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  totalTokens: number;
}

/** The data of each webhook event type. */
export interface WebhookEventData {
  'answer.finished': {
    conversationId: string;
    messageId: string;
    agentId: string;
    agentName: string;
    subject: string;
    tags?: Record<string, string> | null;
    model: string;
    fallbackUsed?: boolean;
    instructionVersion?: number | null;
    usage: WebhookTokenUsage;
    costAmount: number;
    listCostAmount: number;
    currency: string;
    durationMs: number;
    /** webhooks with includeText */
    text?: string;
    /** answers to `send(text, { output })` */
    data?: unknown;
  };
  'answer.failed': {
    conversationId: string;
    agentId: string;
    subject: string;
    tags?: Record<string, string> | null;
    code: AgentErrorCode | string;
    message: string;
  };
  'conversation.started': {
    conversationId: string;
    agentId: string;
    subject: string;
    tags?: Record<string, string> | null;
    kind: ConversationKind;
  };
  'spend.warning': { window: 'month' | 'day'; spent: number; cap: number; percent: number };
  'budget.warning': BudgetEventData;
  'budget.reached': BudgetEventData;
  'webhook.test': Record<string, unknown>;
}

export interface BudgetEventData {
  scope: string;
  target: string;
  period: string;
  spent: number;
  cap: number;
  percent: number;
}

/** The POST body Lambforge sends to a webhook (what verifyWebhook returns). */
export type WebhookEvent = {
  [K in WebhookEventType]: {
    /** `evt_<24 hex>` - the same on every retry: dedupe by it */
    id: string;
    type: K;
    createdAt: string;
    projectId: string;
    data: WebhookEventData[K];
  };
}[WebhookEventType];

// ------------------------------------------- instruction versions (B)

export interface AgentInstructionVersion {
  version: number;
  instructions: string;
  note?: string | null;
  createdBy?: string | null;
  createdAt?: string | null;
  /** the version the agent uses now */
  current?: boolean | null;
}

export interface AgentExperimentArm {
  version: number;
  conversations: number;
  answers: number;
  totalTokens: number;
  costAmount: number;
  listCostAmount: number;
  costPerAnswer: number;
  feedback?: UsageFeedback | null;
}

export interface AgentExperimentResult {
  active: boolean;
  versionA?: number | null;
  versionB?: number | null;
  split?: number | null;
  startedAt?: string | null;
  arms: AgentExperimentArm[];
}

export interface SetExperimentInput {
  active: boolean;
  /** the version to test against the current one */
  versionB?: number;
  /** % of new conversations that get B (1-99) */
  split?: number;
}
