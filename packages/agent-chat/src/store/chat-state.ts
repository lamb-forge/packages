import type { AgentErrorCode, AgentMessage, EmbedAgent } from '@lambforge/agents';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** distinct tool names the answer used */
  tools: string[];
}

export type Notice =
  | { kind: 'busy'; what: 'connecting' | 'thinking' | 'verifying' }
  | { kind: 'error'; code: AgentErrorCode | string }
  | { kind: 'info'; what: 'stopped' };

export interface ChatState {
  /** the panel has been / is on screen */
  shown: boolean;
  agents: EmbedAgent[];
  agentId: string | null;
  /** null = a new conversation (created by the first message) */
  conversationId: string | null;
  messages: ChatMessage[];
  answering: boolean;
  notice: Notice | null;
}

export const initialChatState: ChatState = {
  shown: false,
  agents: [],
  agentId: null,
  conversationId: null,
  messages: [],
  answering: false,
  notice: null,
};

export function toMessage(m: AgentMessage): ChatMessage {
  const tools = (m.toolCalls ?? [])
    .map((c) => c?.name)
    .filter((n): n is string => !!n);
  return { id: m.id, role: m.role, text: m.text ?? '', tools: Array.from(new Set(tools)) };
}
