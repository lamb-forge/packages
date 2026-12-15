import { win } from './dom-setup';

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { render } from '@rxdi/lit-html';
import { Observable, of, Subject, throwError } from 'rxjs';
import { take } from 'rxjs/operators';

import { ChatState, LambforgeAgentChat, renderMarkdown, stringsFor } from '../src/index';

const sleep = (ms = 30) => new Promise((r) => setTimeout(r, ms));
/** visible HTML without lit's comment markers */
const clean = (s: string) => s.replace(/<!--[^>]*-->/g, '').replace(/\s+/g, ' ');

describe('renderMarkdown (never HTML)', () => {
  const html = (md: string) => {
    const div = win.document.createElement('div');
    render(renderMarkdown(md), div as never);
    return clean(div.innerHTML);
  };

  it('markup in an answer stays text', () => {
    const out = html('<img src=x onerror=alert(1)> <script>alert(1)</script>');
    assert.ok(!out.includes('<img'));
    assert.ok(!out.includes('<script'));
    assert.ok(out.includes('&lt;img'));
  });

  it('only http(s) / mailto links, opened safely', () => {
    const out = html('[ok](https://a.example) [bad](javascript:alert(1)) https://b.example/x.');
    const a = win.document.createElement('div');
    render(renderMarkdown('[ok](https://a.example)'), a as never);
    const link = a.querySelector('a')!;
    assert.deepEqual(
      [link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel'), link.textContent],
      ['https://a.example', '_blank', 'noopener noreferrer nofollow', 'ok'],
    );
    assert.ok(!out.includes('javascript:'));
    assert.match(out, /href="https:\/\/b\.example\/x"/);
  });

  it('lists, code, emphasis', () => {
    const out = html('**Overdue**:\n- one `INV-1`\n- *two*\n\n```\ncode <b>\n```');
    assert.match(out, /<strong>Overdue<\/strong>/);
    assert.match(out, /<li>one <code>INV-1<\/code><\/li>/);
    assert.match(out, /<li><em>two<\/em><\/li>/);
    assert.match(out, /<code data-lang="">code &lt;b&gt;<\/code>/);
  });
});

describe('<lambforge-agent-chat>', () => {
  type Ev = { type: string; seq: number; runId: string; conversationId: string; data: unknown };
  let sent: { agent: string; id: string | null; text: string; attachments?: unknown[] }[];
  let aborted: string[];
  let rated: unknown[][];
  let refuseRating: boolean;
  let run: Subject<Ev>;
  let history: unknown;

  const fakeClient = (agents: unknown[]) => ({
    agents: () => of(agents),
    conversations: () => of(history ? [{ id: 'c-old' }] : []),
    agent: (agent: string) => ({
      conversation: (id?: string) => ({
        agent,
        id: id ?? null,
        send: (text: string, options?: { attachments?: unknown[] }): Observable<Ev> => {
          sent.push({ agent, id: id ?? null, text, ...(options?.attachments ? { attachments: options.attachments } : {}) });
          return run.asObservable();
        },
        history: () => of(history),
        events: () => run.asObservable(),
        abort: () => {
          aborted.push(id ?? '');
          return of(true);
        },
        rate: (...args: unknown[]) => {
          rated.push([id, ...args]);
          return refuseRating ? throwError(() => new Error('nope')) : of(true);
        },
      }),
    }),
  });

  type Chat = LambforgeAgentChat & HTMLElement;
  const mount = async (attrs: Record<string, string>, agents: unknown[]) => {
    const el = win.document.createElement('lambforge-agent-chat') as unknown as Chat;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    (el as unknown as { client: unknown }).client = fakeClient(agents);
    win.document.body.appendChild(el as never);
    await sleep();
    return el;
  };
  const $ = (el: Chat, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
  const $$ = (el: Chat, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
  const emit = (e: Partial<Ev> & { type: string }) =>
    run.next({ seq: 1, runId: 'r', conversationId: 'c1', data: {}, ...e } as Ev);

  beforeEach(() => {
    sent = [];
    aborted = [];
    rated = [];
    refuseRating = false;
    run = new Subject();
    history = null;
    win.document.body.innerHTML = '';
  });

  const support = { id: 'a1', name: 'Support', welcome: 'Hi! **How** can I help?', suggestions: ['Overdue invoices?'] };

  it('drawer: nothing loads until opened; then the welcome and suggestions', async () => {
    const el = await mount({}, [support]);
    assert.equal($(el, '.panel')?.hidden, true);
    assert.equal($(el, '.title')?.textContent, 'Chat'); // agents not loaded yet
    const changes: unknown[] = [];
    el.addEventListener('open-change', (e) => changes.push((e as CustomEvent).detail));
    $(el, '.launcher')!.click();
    await sleep();
    assert.equal($(el, '.panel')?.hidden, false);
    assert.deepEqual(changes, [{ open: true }]);
    assert.equal($(el, '.title')?.textContent, 'Support');
    assert.match(clean($(el, '.welcome')!.innerHTML), /<strong>How<\/strong>/);
    assert.equal(($(el, '.picker') as HTMLSelectElement).hidden, true);
    $(el, '.suggestions button')!.click();
    assert.deepEqual(sent, [{ agent: 'a1', id: null, text: 'Overdue invoices?' }]);
  });

  it('a run: the visitor bubble, the answer as markdown, an answer event, then idle', async () => {
    const el = await mount({ mode: 'inline' }, [support]);
    const answers: unknown[] = [];
    el.addEventListener('answer', (e) => answers.push((e as CustomEvent).detail));
    (($(el, 'textarea') as HTMLTextAreaElement).value = 'Which are overdue?');
    $(el, 'form')!.dispatchEvent(new win.Event('submit', { cancelable: true }) as never);
    await sleep();
    assert.equal($(el, '.send')?.textContent?.trim(), 'Stop');
    assert.equal($(el, '.status')?.textContent, 'Thinking');
    emit({ type: 'message', data: { id: 'm1', role: 'user', text: 'Which are overdue?' } });
    emit({ type: 'run-started', seq: 2 });
    emit({ type: 'message', seq: 3, data: { id: 'm2', role: 'assistant', text: '- INV-1\n- INV-2', toolCalls: [{ name: 'ListInvoices' }] } });
    emit({ type: 'done', seq: 4 });
    await sleep();
    assert.deepEqual($$(el, '.msg').map((m) => m.className), ['msg user', 'msg assistant']);
    assert.match(clean($(el, '.msg.assistant')!.innerHTML), /<ul> ?<li>INV-1<\/li>/);
    assert.equal($(el, '.tools')?.textContent, 'Used: ListInvoices');
    assert.deepEqual(answers, [{ text: '- INV-1\n- INV-2', agent: 'a1', conversationId: 'c1' }]);
    assert.equal($(el, '.send')?.textContent?.trim(), 'Send');
    // the next message continues the same conversation
    (($(el, 'textarea') as HTMLTextAreaElement).value = 'And INV-3?');
    $(el, 'form')!.dispatchEvent(new win.Event('submit', { cancelable: true }) as never);
    assert.deepEqual(sent[1], { agent: 'a1', id: 'c1', text: 'And INV-3?' });
  });

  it('files: a paperclip only when the agent takes them; chips; sent with the message', async () => {
    const plain = await mount({ mode: 'inline' }, [support]);
    assert.equal($(plain, '.attach'), null);
    win.document.body.innerHTML = '';

    const el = await mount({ mode: 'inline' }, [{ ...support, allowAttachments: true }]);
    assert.ok($(el, '.attach'));
    const receipt = new File([new Uint8Array(4)], 'receipt.png', { type: 'image/png' });
    const notes = new File(['# n'], 'notes.md');
    el.attach([receipt, notes]);
    await sleep();
    assert.deepEqual($$(el, '.file-name').map((n) => n.textContent), ['receipt.png', 'notes.md']);
    ($$(el, '.file-remove')[1] as HTMLElement).click();
    await sleep();
    assert.deepEqual($$(el, '.file-name').map((n) => n.textContent), ['receipt.png']);
    // files alone: the default text goes with them
    $(el, 'form')!.dispatchEvent(new win.Event('submit', { cancelable: true }) as never);
    await sleep();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].text, 'Please look at the attached files.');
    assert.deepEqual(
      (sent[0].attachments as { name: string; mimeType?: string }[]).map((a) => [a.name, a.mimeType]),
      [['receipt.png', 'image/png']],
    );
    assert.equal($$(el, '.file').length, 0);
    assert.equal($(el, '.msg.user .msg-file')?.textContent, 'receipt.png');
  });

  it('thumbs: rate an answer, a thumbs down asks what was wrong, a refusal puts it back', async () => {
    const el = await mount({ mode: 'inline' }, [support]);
    (($(el, 'textarea') as HTMLTextAreaElement).value = 'Total?');
    $(el, 'form')!.dispatchEvent(new win.Event('submit', { cancelable: true }) as never);
    await sleep();
    // nothing to rate while the visitor's own bubble is local
    assert.equal($$(el, '.thumb').length, 0);
    emit({ type: 'message', data: { id: 'm1', role: 'user', text: 'Total?' } });
    emit({ type: 'message', seq: 2, data: { id: 'm2', role: 'assistant', text: '42' } });
    emit({ type: 'done', seq: 3 });
    await sleep();
    assert.equal($$(el, '.thumb').length, 2);

    $(el, '.thumb')!.click(); // up
    await sleep();
    assert.deepEqual(rated[0], ['c1', 'm2', 'up', undefined]);
    assert.equal($(el, '.thumb')!.getAttribute('aria-pressed'), 'true');
    assert.equal($(el, '.thanks')?.textContent, 'Thanks for the feedback');

    $$(el, '.thumb')[1].click(); // down: the box opens
    await sleep();
    assert.deepEqual(rated[1], ['c1', 'm2', 'down', undefined]);
    const box = $(el, '.comment')!;
    (box.querySelector('input') as HTMLInputElement).value = 'it is 41';
    box.dispatchEvent(new win.Event('submit', { cancelable: true }) as never);
    await sleep();
    assert.deepEqual(rated[2], ['c1', 'm2', 'down', 'it is 41']);
    assert.equal($(el, '.comment'), null);

    refuseRating = true;
    $$(el, '.thumb')[1].click(); // the same thumb again clears - refused, so it stays down
    await sleep();
    assert.deepEqual(rated[3], ['c1', 'm2', null, undefined]);
    assert.equal($$(el, '.thumb')[1].getAttribute('aria-pressed'), 'true');
  });

  it('thumbs: none when the agent does not take ratings', async () => {
    const el = await mount({ mode: 'inline' }, [{ ...support, allowFeedback: false }]);
    (($(el, 'textarea') as HTMLTextAreaElement).value = 'Hi');
    $(el, 'form')!.dispatchEvent(new win.Event('submit', { cancelable: true }) as never);
    emit({ type: 'message', seq: 2, data: { id: 'm2', role: 'assistant', text: 'Hello' } });
    await sleep();
    assert.equal($$(el, '.thumb').length, 0);
  });

  it('Stop cancels the run and aborts it on the server', async () => {
    const el = await mount({ mode: 'inline' }, [support]);
    el.send('long one')([await stateOf(el)]);
    emit({ type: 'message', data: { id: 'm1', role: 'user', text: 'long one' } });
    await sleep();
    $(el, 'form')!.dispatchEvent(new win.Event('submit', { cancelable: true }) as never);
    await sleep();
    assert.deepEqual(aborted, ['c1']);
    assert.equal($(el, '.status')?.textContent, 'Stopped.');
    emit({ type: 'message', seq: 3, data: { id: 'm2', role: 'assistant', text: 'too late' } });
    await sleep();
    assert.equal($$(el, '.msg.assistant').length, 0);
  });

  it('errors show in the locale and as an error event', async () => {
    const el = await mount({ mode: 'inline', locale: 'bg' }, [support]);
    const errors: unknown[] = [];
    el.addEventListener('error', (e) => errors.push((e as unknown as CustomEvent).detail));
    el.send('hi')([await stateOf(el)]);
    emit({ type: 'error', seq: 2, data: { code: 'cap-reached', message: 'cap' } });
    await sleep();
    const status = $(el, '.status')!;
    assert.equal(status.textContent, 'Асистентът не е достъпен в момента - опитайте по-късно.');
    assert.ok(status.classList.contains('error'));
    assert.deepEqual(errors, [{ code: 'cap-reached' }]);
  });

  it('two agents: a picker; the latest conversation is restored', async () => {
    history = {
      id: 'c-old',
      agentId: 'a2',
      lastSeq: 4,
      answering: false,
      messages: [
        { id: 'm1', role: 'user', text: 'earlier' },
        { id: 'm2', role: 'assistant', text: 'answer' },
      ],
    };
    const el = await mount({ mode: 'inline', agent: 'Sales' }, [support, { id: 'a2', name: 'Sales' }]);
    const picker = $(el, '.picker') as HTMLSelectElement;
    assert.equal(picker.hidden, false);
    assert.equal(picker.value, 'a2');
    assert.equal($$(el, '.msg').length, 2);
    assert.equal($(el, '.title')?.textContent, 'Sales');
  });

  it('Escape closes the drawer', async () => {
    const el = await mount({ open: '' }, [support]);
    $(el, '.panel')!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as never);
    await sleep();
    assert.equal(el.hasAttribute('open'), false);
    assert.equal($(el, '.panel')?.hidden, true);
  });

  it('without any session source it says so', async () => {
    const err = console.error;
    console.error = () => undefined;
    const el = win.document.createElement('lambforge-agent-chat') as unknown as Chat;
    el.setAttribute('mode', 'inline');
    win.document.body.appendChild(el as never);
    await sleep();
    console.error = err;
    assert.equal($(el, '.status')?.textContent, 'This chat is not allowed here.');
  });

  it('show-cost: "€0.0042 · 1,234 tokens · model" under the answer; nothing without the attribute', async () => {
    const cost = { costAmount: 0.0042, listCostAmount: 0.0042, currency: 'EUR', totalTokens: 1234, model: 'google/gemini-2.5-flash' };
    const answer = async (attrs: Record<string, string>) => {
      const el = await mount({ mode: 'inline', ...attrs }, [support]);
      el.send('Total?')([await stateOf(el)]);
      emit({ type: 'message', data: { id: 'm1', role: 'user', text: 'Total?' } });
      emit({ type: 'message', seq: 2, data: { id: 'm2', role: 'assistant', text: '42' } });
      emit({ type: 'done', seq: 3, data: { cost } });
      await sleep();
      return el;
    };
    const el = await answer({ 'show-cost': '' });
    assert.equal($(el, '.msg.assistant .cost')?.textContent, '€0.0042 · 1,234 tokens · google/gemini-2.5-flash');
    win.document.body.innerHTML = '';
    run = new Subject();
    const bg = await answer({ 'show-cost': '', locale: 'bg' });
    assert.match($(bg, '.cost')!.textContent!, /0,0042\s€ · 1\s?234 токена · google/);
    win.document.body.innerHTML = '';
    run = new Subject();
    const off = await answer({});
    assert.equal($(off, '.cost'), null);
  });

  /** the state the view rendered last (what a Reader receives) */
  async function stateOf(el: Chat) {
    const store = (el as unknown as { store: { state$: Observable<ChatState> } }).store;
    return new Promise<ChatState>((resolve) => store.state$.pipe(take(1)).subscribe(resolve));
  }
});

describe('strings', () => {
  it('language from bg-BG, overrides merge', () => {
    const s = stringsFor('bg-BG', { send: 'Давай', errors: { network: 'Офлайн' } as never });
    assert.equal(s.send, 'Давай');
    assert.equal(s.errors.network, 'Офлайн');
    assert.equal(s.errors.internal, 'Нещо се обърка - опитайте отново.');
    assert.equal(stringsFor('xx').send, 'Send');
  });
});
