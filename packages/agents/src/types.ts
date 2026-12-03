import { AgentErrorCode } from './errors';

export interface EmbedAgent {
  id: string;
  name: string;
  description?: string | null;
  welcome?: string | null;
  suggestions?: string[] | null;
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

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolCalls?: AgentToolCall[] | null;
  createdAt?: string | null;
}

export interface ConversationSummary {
  id: string;
  agentId: string;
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
  | (EventBase & { type: 'delta'; data: { segment: number; text: string } });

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
