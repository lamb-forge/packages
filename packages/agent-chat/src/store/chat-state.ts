import type { AgentErrorCode, AgentMessage, EmbedAgent } from '@lambforge/agents';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** distinct tool names the answer used */
  tools: string[];
  /** names of the files sent with the message */
  attachments: string[];
}

export type Notice =
  | { kind: 'busy'; what: 'connecting' | 'thinking' | 'verifying' }
  | { kind: 'error'; code: AgentErrorCode | string }
  | { kind: 'info'; what: 'stopped' };

/** The answer while the model writes it (delta events), until it is stored. */
export interface LiveAnswer {
  runId: string;
  segment: number;
  text: string;
}

export interface ChatState {
  /** the panel has been / is on screen */
  shown: boolean;
  agents: EmbedAgent[];
  agentId: string | null;
  /** null = a new conversation (created by the first message) */
  conversationId: string | null;
  messages: ChatMessage[];
  answering: boolean;
  /** the answer being written; replaced by the stored message */
  live: LiveAnswer | null;
  notice: Notice | null;
  /** files picked for the next message (agents with allowAttachments) */
  files: File[];
}

export const initialChatState: ChatState = {
  shown: false,
  agents: [],
  agentId: null,
  conversationId: null,
  messages: [],
  answering: false,
  live: null,
  notice: null,
  files: [],
};

export function toMessage(m: AgentMessage): ChatMessage {
  const tools = (m.toolCalls ?? [])
    .map((c) => c?.name)
    .filter((n): n is string => !!n);
  return {
    id: m.id,
    role: m.role,
    text: m.text ?? '',
    tools: Array.from(new Set(tools)),
    attachments: (m.attachments ?? []).map((a) => a.name),
  };
}
