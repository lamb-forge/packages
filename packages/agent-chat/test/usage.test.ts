import { win } from './dom-setup';

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import type { AgentUsageReport } from '@lambforge/agents';
import { Subject } from 'rxjs';

import { formatMoney, LambforgeAgentUsage, usageStringsFor } from '../src/index';

const sleep = (ms = 30) => new Promise((r) => setTimeout(r, ms));

const totals = (cost: number, tokens: number) => ({
  totalTokens: tokens,
  promptTokens: Math.round(tokens * 0.7),
  completionTokens: Math.round(tokens * 0.3),
  cachedTokens: 0,
  costAmount: cost,
  listCostAmount: cost,
  conversations: 2,
  requests: 3,
});

const report = (over: Partial<AgentUsageReport> = {}): AgentUsageReport => ({
  from: '2026-12-01',
  to: '2026-12-05',
  currency: 'EUR',
  totals: { ...totals(4.27, 12345), conversations: 7, requests: 19 },
  // days 2 and 4 only: the element fills the rest with zeros
  days: [
    { date: '2026-12-02', ...totals(1, 100) },
    { date: '2026-12-04', ...totals(3.27, 12245) },
  ],
  agents: [{ agentId: 'a1', name: 'Tutor', modelName: 'google/gemini-2.5-flash', ...totals(4.27, 12345) }],
  models: [{ modelName: 'google/gemini-2.5-flash', ...totals(4.27, 12345) }],
  subjects: [],
  month: { spent: 4.27, reserved: 0, cap: -1 },
  today: { spent: 0, reserved: 0, cap: -1 },
  subjectDailyCap: -1,
  includedTokensPerMonth: 0,
  monthTokens: 12345,
  feedback: { up: 0, down: 0, satisfaction: null },
  feedbackByAgent: [],
  ...over,
});

type Usage = LambforgeAgentUsage & HTMLElement;

describe('<lambforge-agent-usage>', () => {
  beforeEach(() => {
    win.document.body.innerHTML = '';
  });

  const mount = async (attrs: Record<string, string>, props: Partial<LambforgeAgentUsage> = {}) => {
    const el = win.document.createElement('lambforge-agent-usage') as unknown as Usage;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    Object.assign(el, props);
    const events: Array<[string, unknown]> = [];
    el.addEventListener('load', (e) => events.push(['load', (e as CustomEvent).detail]));
    el.addEventListener('error', (e) => events.push(['error', (e as unknown as CustomEvent).detail]));
    win.document.body.appendChild(el as never);
    await sleep();
    return { el, events };
  };
  const $ = (el: Usage, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
  const $$ = (el: Usage, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
  const text = (el: HTMLElement | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('.report: cards, a bar for every day (gaps as zero), models and agents; a load event', async () => {
    const { el, events } = await mount({}, { report: report() });
    assert.deepEqual(
      $$(el, '.card').map((c) => text(c)),
      ['Cost €4.27', 'Conversations 7', 'Model calls 19', 'Tokens 12,345'],
    );
    const bars = $$(el, '.bar');
    assert.deepEqual(bars.map((b) => b.dataset.date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    assert.deepEqual(bars.map((b) => b.classList.contains('zero')), [true, false, true, false, true]);
    assert.equal(bars[3].style.height, '100%');
    assert.match(text($(el, '[part="models"] tbody')), /google\/gemini-2\.5-flash 2 3 12,345 €4\.27/);
    assert.match(text($(el, '[part="agents"] tbody')), /^Tutor ?google\/gemini-2\.5-flash 2/);
    assert.equal(events.length, 1);
    assert.equal(events[0][0], 'load');
    assert.equal(((events[0][1] as { report: AgentUsageReport }).report.days.length), 5);
  });

  it('usage-url: GETs the customer server with ?days, renders it; a failure is an error event', async () => {
    const asked: string[] = [];
    const realFetch = globalThis.fetch;
    let status = 200;
    (globalThis as { fetch: unknown }).fetch = async (url: string) => {
      asked.push(String(url));
      return { ok: status === 200, status, json: async () => report() };
    };
    try {
      const { el } = await mount({ 'usage-url': '/agent-usage', days: '7' });
      assert.deepEqual(asked, ['https://shop.example.com/agent-usage?days=7']);
      assert.equal(text($(el, '.card.cost .value')), '€4.27');

      status = 403;
      const failed = await mount({ 'usage-url': '/agent-usage' });
      assert.equal(text($(failed.el, '.status.error')), 'The usage could not be loaded - try again.');
      assert.deepEqual(failed.events, [['error', { code: 'unauthorized', message: 'usage-url answered 403' }]]);
    } finally {
      (globalThis as { fetch: unknown }).fetch = realFetch;
    }
  });

  it('.getReport (an Observable): loading first, then the report; a new source reloads', async () => {
    const source = new Subject<AgentUsageReport>();
    const asked: number[] = [];
    const { el } = await mount({ days: '14' }, {
      getReport: ({ days }) => {
        asked.push(days);
        return source.asObservable();
      },
    });
    assert.deepEqual(asked, [14]);
    assert.equal(text($(el, '.status')), 'Loading usage');
    source.next(report());
    await sleep();
    assert.equal(text($(el, '.card.cost .value')), '€4.27');

    el.report = report({ totals: { ...totals(9, 1), conversations: 1, requests: 1 } });
    await sleep();
    assert.equal(text($(el, '.card.cost .value')), '€9.00');
  });

  it('bg locale, dark theme; an empty report says so', async () => {
    const empty = report({ totals: { ...totals(0, 0), conversations: 0, requests: 0 }, days: [], agents: [], models: [] });
    const { el } = await mount({ locale: 'bg', theme: 'dark' }, { report: empty });
    assert.equal(el.getAttribute('theme'), 'dark');
    assert.equal(text($(el, 'h2')), 'Използване на агентите');
    assert.equal(text($(el, '.status')), 'Все още няма използване в този период.');
    assert.equal($$(el, '.bar').length, 0);
  });
});

describe('formatMoney / usage strings', () => {
  it('small amounts keep their digits; locales and unknown currencies', () => {
    assert.equal(formatMoney(0.0042, 'EUR', 'en'), '€0.0042');
    assert.equal(formatMoney(4.2, 'EUR', 'en'), '€4.20');
    assert.equal(formatMoney(0, 'USD', 'en'), '$0.00');
    assert.equal(formatMoney(0.0000421, 'EUR', 'en'), '€0.000042');
    assert.match(formatMoney(1.5, 'EUR', 'bg'), /^1,50\s€$/);
    assert.match(formatMoney(1, 'XXXX', 'en'), /XXXX/);
    assert.equal(usageStringsFor('bg-BG', { cost: 'Разход' }).cost, 'Разход');
  });
});
