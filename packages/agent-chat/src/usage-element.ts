import type { AgentUsageReport, UsageTotals } from '@lambforge/agents';
import { fillUsageDays } from '@lambforge/agents';
import { Component } from '@rhtml/component';
import { html, LitElement, property, unsafeCSS } from '@rxdi/lit-html';
import { BehaviorSubject, defer, from, isObservable, Observable, of } from 'rxjs';
import { catchError, map, startWith, switchMap, take, tap } from 'rxjs/operators';

import { formatMoney, formatNumber } from './format';
import { UsageStrings, usageStringsFor } from './strings';
import { USAGE_STYLES } from './usage-styles';

export const USAGE_TAG = 'lambforge-agent-usage';

/** Where the report comes from: a value, a Promise or an Observable. */
export type UsageReportSource = (options: {
  days: number;
}) => AgentUsageReport | Promise<AgentUsageReport> | Observable<AgentUsageReport>;

/** What the element renders. */
export type UsageView =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; report: AgentUsageReport }
  | { status: 'error'; code: string; message: string };

interface Inputs {
  report?: AgentUsageReport;
  getReport?: UsageReportSource;
  usageUrl: string;
  days: number;
}

type Row = UsageTotals & { label: string; sub?: string | null };

/**
 * The agents' usage on your own page (plan 67 K): cost, conversations,
 * model calls and tokens, a bar per day, the models and the agents.
 *
 * The numbers come from YOUR server (it calls `lf.usage.get()` with a
 * `usage:read` key - never put the key in the page). Give it ONE source:
 * `usage-url` (GET, JSON report; `?days=N` is added), `.report` or
 * `.getReport`.
 *
 * Style A (`@rhtml/component`): `State` is a plain observable - every
 * change of a source reloads it (OnUpdate), the view only renders it.
 *
 * @customElement lambforge-agent-usage
 *
 * @attr {string} usage-url - your endpoint answering the usage report (JSON)
 * @attr {number} days - the window asked for (default 30)
 * @attr {'light'|'dark'} theme
 * @attr {string} locale - `en`, `bg` (default: the page's `lang`)
 *
 * @prop {AgentUsageReport} report - a report you already have
 * @prop {(o: { days: number }) => Promise<AgentUsageReport> | Observable<AgentUsageReport>} getReport - your loader
 * @prop {Partial<UsageStrings>} strings - override any text
 *
 * @fires load - `{ report }` a report is shown
 * @fires error - `{ code, message }` it could not be loaded
 *
 * @csspart usage
 * @csspart header
 * @csspart cards
 * @csspart card
 * @csspart chart
 * @csspart bar
 * @csspart models
 * @csspart agents
 * @csspart status
 *
 * @cssprop --lf-usage-accent - the bars (#4f46e5)
 * @cssprop --lf-usage-bg
 * @cssprop --lf-usage-fg
 * @cssprop --lf-usage-muted
 * @cssprop --lf-usage-border
 * @cssprop --lf-usage-card-bg
 * @cssprop --lf-usage-error
 * @cssprop --lf-usage-radius
 * @cssprop --lf-usage-font
 * @cssprop --lf-usage-chart-height - 140px
 */
@Component<UsageView, [], LambforgeAgentUsage>({
  Settings: { selector: USAGE_TAG, styles: [unsafeCSS(USAGE_STYLES)] },
  Loading: () => html``,
  Error: () => html``,
  State(this: LambforgeAgentUsage) {
    return this.connect();
  },
  Render: () =>
    function (this: LambforgeAgentUsage, state: UsageView) {
      return this.view(state);
    },
})
export class LambforgeAgentUsage extends LitElement {
  @property({ attribute: 'usage-url' }) usageUrl = '';
  @property({ type: Number }) days = 30;
  @property({ reflect: true }) theme: 'light' | 'dark' = 'light';
  @property() locale = '';
  /** A report you already have (wins over the other sources). */
  @property({ attribute: false }) report?: AgentUsageReport;
  /** Your loader, when not using `usage-url`. */
  @property({ attribute: false }) getReport?: UsageReportSource;
  /** Override any text (see UsageStrings). */
  @property({ attribute: false }) strings: Partial<UsageStrings> = {};

  private readonly reload$ = new BehaviorSubject<void>(undefined);
  /** the inputs of the shown (or loading) report */
  private loaded: Inputs | null = null;

  get t(): UsageStrings {
    return usageStringsFor(this.lang_(), this.strings);
  }

  private lang_() {
    return this.locale || this.ownerDocument.documentElement.lang || 'en';
  }

  private inputs(): Inputs {
    return { report: this.report, getReport: this.getReport, usageUrl: this.usageUrl, days: this.days };
  }

  /** Reload when a source changed after the first load. */
  OnUpdate() {
    const now = this.inputs();
    const last = this.loaded;
    if (!last) return;
    if (
      now.report !== last.report ||
      now.getReport !== last.getReport ||
      now.usageUrl !== last.usageUrl ||
      now.days !== last.days
    ) {
      this.reload();
    }
  }

  /** Load the report again (e.g. a refresh button of your page). */
  reload() {
    this.loaded = this.inputs();
    this.reload$.next();
  }

  /** Cold: <r-renderer> subscribes once; each reload switches to a new load. */
  connect(): Observable<UsageView> {
    return this.reload$.pipe(
      switchMap(() => {
        const inputs = this.inputs();
        this.loaded = inputs;
        const source$ = this.source$(inputs);
        if (!source$) return of<UsageView>({ status: 'idle' });
        return source$.pipe(
          take(1),
          map((report) => fillUsageDays(report)),
          tap((report) => this.emit('load', { report })),
          map((report): UsageView => ({ status: 'ready', report })),
          catchError((e) => {
            const code = String((e as { code?: string })?.code ?? 'network');
            const message = String((e as Error)?.message ?? e);
            this.emit('error', { code, message });
            return of<UsageView>({ status: 'error', code, message });
          }),
          startWith<UsageView>({ status: 'loading' }),
        );
      }),
    );
  }

  private source$(inputs: Inputs): Observable<AgentUsageReport> | null {
    if (inputs.report) return of(inputs.report);
    if (inputs.getReport) {
      const load = inputs.getReport;
      return defer(() => {
        const value = load({ days: inputs.days });
        return isObservable(value) ? value : from(Promise.resolve(value));
      });
    }
    if (inputs.usageUrl) {
      const url = new URL(inputs.usageUrl, this.ownerDocument.baseURI);
      if (!url.searchParams.has('days')) url.searchParams.set('days', String(inputs.days));
      return defer(() =>
        fetch(url.toString(), { credentials: 'include', headers: { accept: 'application/json' } }),
      ).pipe(
        switchMap((res) => {
          if (!res.ok) {
            throw Object.assign(new Error(`usage-url answered ${res.status}`), {
              code: res.status === 401 || res.status === 403 ? 'unauthorized' : 'network',
            });
          }
          return from(res.json() as Promise<AgentUsageReport>);
        }),
      );
    }
    return null;
  }

  private emit(type: string, detail: Record<string, unknown>) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  // --------------------------------------------------------------- view

  money(amount: number, currency: string): string {
    return formatMoney(amount, currency, this.lang_());
  }

  number(value: number): string {
    return formatNumber(value, this.lang_());
  }

  view(state: UsageView) {
    const t = this.t;
    if (state.status !== 'ready') {
      const text = state.status === 'error' ? t.error : state.status === 'loading' ? t.loading : '';
      return html`<section class="usage" part="usage" aria-busy=${String(state.status === 'loading')}>
        <header part="header"><h2>${t.title}</h2></header>
        <div class="status ${state.status === 'error' ? 'error' : ''}" part="status" role="status">${text}</div>
      </section>`;
    }
    const r = state.report;
    const totals = r.totals ?? ({} as UsageTotals);
    const empty = !(totals.requests || totals.totalTokens || totals.conversations);
    return html`<section class="usage" part="usage">
      <header part="header">
        <h2>${t.title}</h2>
        <span class="window">${r.from} – ${r.to}</span>
      </header>
      <div class="cards" part="cards">
        ${this.card('cost', t.cost, this.money(totals.costAmount, r.currency))}
        ${this.card('conversations', t.conversations, this.number(totals.conversations))}
        ${this.card('requests', t.requests, this.number(totals.requests))}
        ${this.card('tokens', t.tokens, this.number(totals.totalTokens))}
      </div>
      ${empty
        ? html`<div class="status" part="status" role="status">${t.empty}</div>`
        : html`${this.chart(r)}
            ${this.table('models', t.models, t.model, r, (r.models ?? []).map((m) => ({ ...m, label: m.modelName })))}
            ${this.table(
              'agents',
              t.agents,
              t.agent,
              r,
              (r.agents ?? []).map((a) => ({ ...a, label: a.name || a.agentId, sub: a.modelName })),
            )}`}
    </section>`;
  }

  private card(key: string, label: string, value: string) {
    return html`<div class="card ${key}" part="card">
      <div class="label">${label}</div>
      <div class="value">${value}</div>
    </div>`;
  }

  /** One bar per day: cost, or tokens while everything is inside the included tokens. */
  private chart(r: AgentUsageReport) {
    const days = r.days ?? [];
    if (!days.length) return '';
    const byCost = days.some((d) => d.costAmount > 0);
    const value = (d: UsageTotals) => (byCost ? d.costAmount : d.totalTokens) || 0;
    const max = Math.max(...days.map(value), 0);
    return html`<div>
      <h3>${this.t.perDay}</h3>
      <div class="bars" part="chart" role="img" aria-label=${this.t.perDay}>
        ${days.map((d) => {
          const v = value(d);
          const pct = max > 0 ? Math.max(v > 0 ? 2 : 0, (v / max) * 100) : 0;
          const label = `${d.date}: ${this.money(d.costAmount, r.currency)} · ${this.number(d.totalTokens)} ${this.t.tokens.toLowerCase()}`;
          return html`<div class="bar ${v > 0 ? '' : 'zero'}" part="bar" style="height: ${pct}%" title=${label} data-date=${d.date}></div>`;
        })}
      </div>
      <div class="axis"><span>${days[0].date}</span><span>${days[days.length - 1].date}</span></div>
    </div>`;
  }

  private table(part: string, title: string, first: string, r: AgentUsageReport, rows: Row[]) {
    if (!rows.length) return '';
    const t = this.t;
    return html`<div class="table-wrap" part=${part}>
      <h3>${title}</h3>
      <table>
        <thead>
          <tr><th>${first}</th><th>${t.conversations}</th><th>${t.requests}</th><th>${t.tokens}</th><th>${t.cost}</th></tr>
        </thead>
        <tbody>
          ${rows.map(
            (row) => html`<tr>
              <td>${row.label}${row.sub ? html`<span class="sub">${row.sub}</span>` : ''}</td>
              <td>${this.number(row.conversations)}</td>
              <td>${this.number(row.requests)}</td>
              <td>${this.number(row.totalTokens)}</td>
              <td>${this.money(row.costAmount, r.currency)}</td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'lambforge-agent-usage': LambforgeAgentUsage;
  }
}
