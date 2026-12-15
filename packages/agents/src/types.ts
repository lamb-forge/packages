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
  | (EventBase & { type: 'done'; data: { usage?: { totalTokens?: number } } })
  | (EventBase & {
      type: 'error';
      data: { code: AgentErrorCode; message: string };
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
  agents: Array<UsageTotals & { agentId: string }>;
  models: Array<UsageTotals & { modelName: string }>;
  /** the 10 most expensive visitors */
  subjects: Array<UsageTotals & { subject: string }>;
  /** the project's spend this month and today against its plan's caps */
  month: UsageSpendWindow;
  today: UsageSpendWindow;
  subjectDailyCap: number;
  /** tokens a month the plan includes (-1 = all) and used this month */
  includedTokensPerMonth: number;
  monthTokens: number;
  feedback: UsageFeedback;
  feedbackByAgent: Array<UsageFeedback & { agentId: string }>;
}
