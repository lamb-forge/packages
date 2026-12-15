import type { AgentEvent } from '@lambforge/agents';
import { attachmentsProblem } from '@lambforge/agents';
import { on, reducer } from 'ts-action';

import {
  addFiles,
  agentEvent,
  closeComment,
  agentsLoaded,
  connecting,
  failed,
  historyLoaded,
  newConversation,
  pickAgent,
  rate,
  rateFailed,
  removeFile,
  runEnded,
  sendMessage,
  shown,
  stop,
  verifying,
} from './chat-actions';
import { ChatState, initialChatState, toMessage } from './chat-state';

const LOCAL_ID = /^local:/;
const empty = {
  conversationId: null,
  messages: [],
  answering: false,
  live: null,
  notice: null,
  files: [] as File[],
  commentFor: null,
};

export const chatReducer = reducer<ChatState>(
  initialChatState,

  on(shown, (s, { payload }): ChatState => (s.shown || !payload ? s : { ...s, shown: true })),
  on(connecting, (s): ChatState => ({ ...s, notice: { kind: 'busy', what: 'connecting' } })),
  on(failed, (s, { payload }): ChatState => ({
    ...s,
    answering: false,
    live: null,
    notice: { kind: 'error', code: payload },
  })),
  on(verifying, (s, { payload }): ChatState => ({
    ...s,
    notice: payload
      ? { kind: 'busy', what: 'verifying' }
      : s.notice?.kind === 'busy' && s.notice.what === 'verifying'
        ? null
        : s.notice,
  })),

  on(agentsLoaded, (s, { payload }): ChatState => ({
    ...s,
    agents: payload.agents,
    agentId: payload.agentId,
    notice: payload.agentId ? null : { kind: 'error', code: 'agent-unavailable' },
  })),
  on(pickAgent, (s, { payload }): ChatState => ({ ...s, ...empty, agentId: payload })),
  on(historyLoaded, (s, { payload }): ChatState =>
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
  on(newConversation, (s): ChatState => ({ ...s, ...empty })),

  on(sendMessage, (s, { payload }): ChatState => ({
    ...s,
    // shown at once; replaced by the stored copy when it arrives
    messages: [
      ...s.messages,
      {
        id: `local:${s.messages.length}`,
        role: 'user',
        text: payload.text,
        tools: [],
        attachments: (payload.files ?? []).map((f) => f.name),
        feedback: null,
      },
    ],
    files: [],
    answering: true,
    notice: { kind: 'busy', what: 'thinking' },
  })),
  on(addFiles, (s, { payload }): ChatState => {
    // the agent's owner decides (Embed -> Visitors may attach files); the
    // server refuses too, this only says so before anything is uploaded
    const agent = s.agents.find((a) => a.id === s.agentId);
    if (!agent?.allowAttachments) return { ...s, notice: { kind: 'error', code: 'attachments-off' } };
    const files = [...s.files, ...payload];
    const problem = attachmentsProblem(files);
    // a refused pick keeps the files already chosen
    if (problem) return { ...s, notice: { kind: 'error', code: problem } };
    return { ...s, files, notice: s.notice?.kind === 'error' ? null : s.notice };
  }),
  on(removeFile, (s, { payload }): ChatState => ({
    ...s,
    files: s.files.filter((_, i) => i !== payload),
    notice: s.notice?.kind === 'error' ? null : s.notice,
  })),
  on(agentEvent, (s, { payload }): ChatState => withEvent(s, payload)),
  on(runEnded, (s): ChatState => ({
    ...s,
    answering: false,
    live: null,
    notice: s.notice?.kind === 'busy' ? null : s.notice,
  })),
  on(rate, (s, { payload }): ChatState => ({
    ...s,
    messages: s.messages.map((m) =>
      m.id === payload.messageId ? { ...m, feedback: payload.rating } : m,
    ),
    // a fresh thumbs down asks what was wrong; a comment or anything else closes it
    commentFor:
      payload.rating === 'down' && payload.comment === undefined && payload.previous !== 'down'
        ? payload.messageId
        : null,
  })),
  on(rateFailed, (s, { payload }): ChatState => ({
    ...s,
    messages: s.messages.map((m) =>
      m.id === payload.messageId ? { ...m, feedback: payload.previous } : m,
    ),
    commentFor: s.commentFor === payload.messageId ? null : s.commentFor,
  })),
  on(closeComment, (s): ChatState => ({ ...s, commentFor: null })),
  on(stop, (s): ChatState => ({ ...s, answering: false, live: null, notice: { kind: 'info', what: 'stopped' } })),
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
  if (event.type === 'done') return withCost({ ...s, conversationId }, event);
  if (event.type === 'step') return withStep({ ...s, conversationId }, event);
  if (event.type !== 'message' || !event.data?.id) return { ...s, conversationId };
  const message = { ...toMessage(event.data), runId: event.runId ?? null };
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

/** A tool call started: "thinking" says what the agent is checking. */
function withStep(s: ChatState, event: Extract<AgentEvent, { type: 'step' }>): ChatState {
  if (!s.answering || s.notice?.kind !== 'busy' || s.notice.what !== 'thinking') return s;
  const n = Number(event.data?.step) || 0;
  if (s.notice.step && n < s.notice.step.n) return s;
  const tool = typeof event.data?.tool === 'string' && event.data.tool ? event.data.tool : null;
  return { ...s, notice: { ...s.notice, step: { n, tool } } };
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

/** A preview's `done` carries what the answer cost: keep it on that answer. */
function withCost(s: ChatState, event: Extract<AgentEvent, { type: 'done' }>): ChatState {
  const cost = event.data?.cost;
  if (!cost) return s;
  const answers = s.messages
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.role === 'assistant');
  const target =
    answers.filter(({ m }) => event.runId && m.runId === event.runId).pop() ?? answers.pop();
  if (!target) return s;
  const messages = [...s.messages];
  messages[target.i] = { ...target.m, cost };
  return { ...s, messages };
}
