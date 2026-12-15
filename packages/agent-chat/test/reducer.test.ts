import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { AgentEvent } from '@lambforge/agents';

import {
  addFiles,
  agentEvent,
  agentsLoaded,
  chatReducer,
  ChatState,
  historyLoaded,
  initialChatState,
  pickAgent,
  removeFile,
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

  it('files: only for an agent that takes them, checked before upload, cleared when sent', () => {
    const file = (name: string, size: number, type = '') => new File([new Uint8Array(size)], name, { type });
    const closed = run(
      agentsLoaded({ agents: [{ id: 'a1', name: 'Support' }], agentId: 'a1' }),
      addFiles([file('r.png', 10, 'image/png')]),
    );
    assert.deepEqual(closed.files, []);
    assert.deepEqual(closed.notice, { kind: 'error', code: 'attachments-off' });

    const open = [
      agentsLoaded({ agents: [{ id: 'a1', name: 'Receipts', allowAttachments: true }], agentId: 'a1' }),
    ];
    const picked = run(...open, addFiles([file('r.png', 10, 'image/png'), file('notes.md', 5)]));
    assert.deepEqual(picked.files.map((f) => f.name), ['r.png', 'notes.md']);
    assert.equal(picked.notice, null);

    const refused = run(...open, addFiles([file('r.png', 10, 'image/png')]), addFiles([file('a.exe', 1)]));
    assert.deepEqual(refused.files.map((f) => f.name), ['r.png']);
    assert.deepEqual(refused.notice, { kind: 'error', code: 'attachment-invalid' });
    assert.equal(run(...open, addFiles([file('big.jpg', 6 * 1024 * 1024, 'image/jpeg')])).notice?.kind, 'error');

    const removed = run(...open, addFiles([file('a.txt', 1), file('b.txt', 1)]), removeFile(0));
    assert.deepEqual(removed.files.map((f) => f.name), ['b.txt']);

    const files = picked.files;
    const sent = run(
      ...open,
      addFiles(files),
      sendMessage({ agentId: 'a1', conversationId: null, text: 'read', files }),
    );
    assert.deepEqual(sent.files, []);
    assert.deepEqual(sent.messages[0].attachments, ['r.png', 'notes.md']);
    // another agent starts without the picked files
    assert.deepEqual(run(...open, addFiles(files), pickAgent('a2')).files, []);
  });

  it('step events say what the agent checks under "thinking"; a name only when given', () => {
    const base = [
      agentsLoaded({ agents: [{ id: 'a1', name: 'Support' }], agentId: 'a1' }),
      sendMessage({ agentId: 'a1', conversationId: null, text: 'hi' }),
    ];
    const generic = run(...base, ev({ type: 'step', seq: 0, data: { step: 1, tool: null } } as never));
    assert.deepEqual(generic.notice, { kind: 'busy', what: 'thinking', step: { n: 1, tool: null } });
    const named = run(
      ...base,
      ev({ type: 'step', seq: 0, data: { step: 2, tool: 'ListInvoices' } } as never),
      // a late, earlier step never goes back
      ev({ type: 'step', seq: 0, data: { step: 1, tool: 'Old' } } as never),
    );
    assert.deepEqual(named.notice, { kind: 'busy', what: 'thinking', step: { n: 2, tool: 'ListInvoices' } });
    // not answering: ignored
    const idle = run(ev({ type: 'step', seq: 0, data: { step: 1, tool: 'X' } } as never));
    assert.equal(idle.notice, null);
  });

  it('show-cost: a done event with a cost lands on that run\'s answer', () => {
    const cost = { costAmount: 0.0042, listCostAmount: 0.0042, currency: 'EUR', totalTokens: 1234, model: 'm/x' };
    const s = run(
      agentsLoaded({ agents: [{ id: 'a1', name: 'Support' }], agentId: 'a1' }),
      sendMessage({ agentId: 'a1', conversationId: null, text: 'hi' }),
      ev({ type: 'message', runId: 'r1', data: { id: 'm1', role: 'user', text: 'hi' } } as never),
      ev({ type: 'message', seq: 2, runId: 'r1', data: { id: 'm2', role: 'assistant', text: 'one' } } as never),
      ev({ type: 'message', seq: 3, runId: 'r2', data: { id: 'm3', role: 'assistant', text: 'two' } } as never),
      ev({ type: 'done', seq: 4, runId: 'r1', data: { cost } } as never),
      ev({ type: 'done', seq: 5, runId: 'r2', data: { usage: { totalTokens: 3 } } } as never),
    );
    assert.deepEqual(s.messages.map((m) => [m.id, m.cost ?? null]), [['m1', null], ['m2', cost], ['m3', null]]);
  });
});
