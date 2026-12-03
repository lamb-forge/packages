import type { AgentEvent } from '@lambforge/agents';
import { on, reducer } from 'ts-action';

import {
  agentEvent,
  agentsLoaded,
  connecting,
  failed,
  historyLoaded,
  newConversation,
  pickAgent,
  runEnded,
  sendMessage,
  shown,
  stop,
  verifying,
} from './chat-actions';
import { ChatState, initialChatState, toMessage } from './chat-state';

const LOCAL_ID = /^local:/;
const empty = { conversationId: null, messages: [], answering: false, live: null, notice: null };

export const chatReducer = reducer<ChatState>(
  initialChatState,

  on(shown, (s, { payload }) => (s.shown || !payload ? s : { ...s, shown: true })),
  on(connecting, (s) => ({ ...s, notice: { kind: 'busy', what: 'connecting' } })),
  on(failed, (s, { payload }) => ({
    ...s,
    answering: false,
    live: null,
    notice: { kind: 'error', code: payload },
  })),
  on(verifying, (s, { payload }) => ({
    ...s,
    notice: payload
      ? { kind: 'busy', what: 'verifying' }
      : s.notice?.kind === 'busy' && s.notice.what === 'verifying'
        ? null
        : s.notice,
  })),

  on(agentsLoaded, (s, { payload }) => ({
    ...s,
    agents: payload.agents,
    agentId: payload.agentId,
    notice: payload.agentId ? null : { kind: 'error', code: 'agent-unavailable' },
  })),
  on(pickAgent, (s, { payload }) => ({ ...s, ...empty, agentId: payload })),
  on(historyLoaded, (s, { payload }) =>
    payload.agentId !== s.agentId
      ? s
      : {
          ...s,
          conversationId: payload.detail.id,
          messages: (payload.detail.messages ?? []).map(toMessage),
          answering: !!payload.detail.answering,
          live: null,
          notice: payload.detail.answering ? { kind: 'busy', what: 'thinking' } : null,
        },
  ),
  on(newConversation, (s) => ({ ...s, ...empty })),

  on(sendMessage, (s, { payload }) => ({
    ...s,
    // shown at once; replaced by the stored copy when it arrives
    messages: [
      ...s.messages,
      { id: `local:${s.messages.length}`, role: 'user', text: payload.text, tools: [] },
    ],
    answering: true,
    notice: { kind: 'busy', what: 'thinking' },
  })),
  on(agentEvent, (s, { payload }) => withEvent(s, payload)),
  on(runEnded, (s) => ({
    ...s,
    answering: false,
    live: null,
    notice: s.notice?.kind === 'busy' ? null : s.notice,
  })),
  on(stop, (s) => ({ ...s, answering: false, live: null, notice: { kind: 'info', what: 'stopped' } })),
);

function withEvent(s: ChatState, event: AgentEvent): ChatState {
  const conversationId = s.conversationId ?? event.conversationId;
  if (event.conversationId !== conversationId) return s;
  if (event.type === 'error') {
    return {
      ...s,
      conversationId,
      live: null,
      notice: { kind: 'error', code: event.data?.code ?? 'internal' },
    };
  }
  if (event.type === 'delta') return withDelta({ ...s, conversationId }, event);
  if (event.type !== 'message' || !event.data?.id) return { ...s, conversationId };
  const message = toMessage(event.data);
  if (s.messages.some((m) => m.id === message.id)) return { ...s, conversationId };
  const messages = [...s.messages];
  const local =
    message.role === 'user'
      ? messages.findIndex((m) => LOCAL_ID.test(m.id) && m.text === message.text)
      : -1;
  if (local >= 0) messages[local] = message;
  else messages.push(message);
  // the stored answer replaces the text written live
  const live = message.role === 'assistant' ? null : s.live;
  return { ...s, conversationId, messages, live };
}

/** A delta carries the whole text of its segment; a later segment starts over. */
function withDelta(s: ChatState, event: Extract<AgentEvent, { type: 'delta' }>): ChatState {
  if (!s.answering || !event.runId) return s;
  const segment = Number(event.data?.segment) || 0;
  const text = typeof event.data?.text === 'string' ? event.data.text : '';
  const current = s.live?.runId === event.runId ? s.live : null;
  // deltas can arrive out of order: never go back to an earlier segment
  if (current && segment < current.segment) return s;
  if (current && segment === current.segment && text.length < current.text.length) return s;
  return { ...s, live: { runId: event.runId, segment, text } };
}
