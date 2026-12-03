import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { AgentEvent } from '@lambforge/agents';

import {
  agentEvent,
  agentsLoaded,
  chatReducer,
  ChatState,
  historyLoaded,
  initialChatState,
  pickAgent,
  runEnded,
  sendMessage,
  stop,
} from '../src/store';

const run = (...actions: Parameters<typeof chatReducer>[1][]) =>
  actions.reduce<ChatState>((s, a) => chatReducer(s, a), initialChatState);
const ev = (e: Partial<AgentEvent> & { type: string }) =>
  agentEvent({ conversationId: 'c1', seq: 1, runId: 'r', ...e } as AgentEvent);

describe('chatReducer', () => {
  it('a sent message shows at once and is replaced by the stored copy', () => {
    const s = run(
      agentsLoaded({ agents: [{ id: 'a1', name: 'Support' }], agentId: 'a1' }),
      sendMessage({ agentId: 'a1', conversationId: null, text: 'hi' }),
    );
    assert.equal(s.answering, true);
    assert.deepEqual(s.notice, { kind: 'busy', what: 'thinking' });
    assert.equal(s.messages[0].id, 'local:0');
    const t = run(
      agentsLoaded({ agents: [{ id: 'a1', name: 'Support' }], agentId: 'a1' }),
      sendMessage({ agentId: 'a1', conversationId: null, text: 'hi' }),
      ev({ type: 'message', data: { id: 'm1', role: 'user', text: 'hi' } } as never),
      ev({ type: 'message', data: { id: 'm2', role: 'assistant', text: 'hello', toolCalls: [{ name: 'A' }, { name: 'A' }] } } as never),
      ev({ type: 'message', data: { id: 'm2', role: 'assistant', text: 'hello' } } as never),
      runEnded(),
    );
    assert.deepEqual(t.messages.map((m) => m.id), ['m1', 'm2']);
    assert.deepEqual(t.messages[1].tools, ['A']);
    assert.equal(t.conversationId, 'c1');
    assert.equal(t.answering, false);
    assert.equal(t.notice, null);
  });

  it('deltas show the answer as it is written; the stored answer replaces it', () => {
    const start = [
      agentsLoaded({ agents: [{ id: 'a1', name: 'Support' }], agentId: 'a1' }),
      sendMessage({ agentId: 'a1', conversationId: null, text: 'hi' }),
    ];
    const d = (segment: number, text: string, runId = 'r') =>
      ev({ type: 'delta', seq: 0, runId, data: { segment, text } } as never);
    const s = run(...start, d(0, 'Let me'), d(0, 'Let me check'));
    assert.deepEqual(s.live, { runId: 'r', segment: 0, text: 'Let me check' });
    // a late, shorter delta of the same segment and an older segment are ignored
    const t = run(...start, d(0, 'Let me check'), d(1, ''), d(0, 'Let me'), d(1, 'You have'));
    assert.deepEqual(t.live, { runId: 'r', segment: 1, text: 'You have' });
    const u = run(
      ...start,
      d(1, 'You have 3'),
      ev({ type: 'message', data: { id: 'm2', role: 'assistant', text: 'You have 3 tasks' } } as never),
    );
    assert.equal(u.live, null);
    assert.equal(u.messages.at(-1)?.text, 'You have 3 tasks');
  });

  it('no live text outside a run; stop, error and run end clear it', () => {
    const d = ev({ type: 'delta', seq: 0, data: { segment: 0, text: 'x' } } as never);
    assert.equal(run(d).live, null);
    const start = [
      agentsLoaded({ agents: [{ id: 'a1', name: 'Support' }], agentId: 'a1' }),
      sendMessage({ agentId: 'a1', conversationId: null, text: 'hi' }),
      d,
    ];
    assert.equal(run(...start, stop({ agentId: 'a1', conversationId: null })).live, null);
    assert.equal(run(...start, runEnded()).live, null);
    assert.equal(
      run(...start, ev({ type: 'error', data: { code: 'internal', message: 'x' } } as never)).live,
      null,
    );
  });

  it('events of another conversation are ignored; an error stays shown after the run', () => {
    const s = run(
      historyLoaded({ agentId: null as never, detail: { id: 'c1', agentId: 'a1', messages: [] } }),
      ev({ type: 'message', conversationId: 'other', data: { id: 'x', role: 'assistant', text: 'no' } } as never),
      ev({ type: 'error', data: { code: 'cap-reached', message: 'cap' } } as never),
      runEnded(),
    );
    assert.equal(s.messages.length, 0);
    assert.deepEqual(s.notice, { kind: 'error', code: 'cap-reached' });
  });

  it('history of an answering conversation; picking another agent clears it; stop', () => {
    const s = run(
      agentsLoaded({ agents: [], agentId: 'a1' }),
      historyLoaded({ agentId: 'a1', detail: { id: 'c1', agentId: 'a1', answering: true, messages: [{ id: 'm1', role: 'user', text: 'q' }] } }),
    );
    assert.equal(s.answering, true);
    assert.equal(s.messages.length, 1);
    const stopped = chatReducer(s, stop({ agentId: 'a1', conversationId: 'c1' }));
    assert.deepEqual(stopped.notice, { kind: 'info', what: 'stopped' });
    const other = chatReducer(s, pickAgent('a2'));
    assert.deepEqual([other.agentId, other.conversationId, other.messages.length], ['a2', null, 0]);
    // a late history of the previous agent does not land
    assert.equal(chatReducer(other, historyLoaded({ agentId: 'a1', detail: { id: 'c1', agentId: 'a1', messages: [] } })), other);
  });

  it('no agent for this session', () => {
    assert.deepEqual(run(agentsLoaded({ agents: [], agentId: null })).notice, {
      kind: 'error',
      code: 'agent-unavailable',
    });
  });
});
