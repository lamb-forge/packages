/**
 * `@lambforge/sdk/ai`: what the AI (your agents) costs - tokens, money,
 * conversations per day / agent / model / visitor / tag - and customer
 * budgets. The same operations and types as `lf.usage` / `lf.budgets` of
 * `@lambforge/agents`. The API key needs `usage:read` (reads) and
 * `budgets:manage` (budget writes).
 */
import { Observable } from 'rxjs';

import { given, LambforgeClient } from './client';
import { AI_DOCS } from './documents';
import {
  AgentBudget,
  AgentBudgetInput,
  AgentBudgetStatus,
  AgentUsageReport,
  ConversationUsage,
  ConversationUsageOptions,
  Page,
  UsageCsvOptions,
  UsageOptions,
} from './types';

export { LambforgeClient, LambforgeOptions } from './client';
export type {
  AgentBudget,
  AgentBudgetInput,
  AgentBudgetStatus,
  AgentBudgetWindow,
  AgentUsageReport,
  ConversationUsage,
  ConversationUsageOptions,
  Page,
  UsageCsvGroupBy,
  UsageCsvOptions,
  UsageOptions,
  UsageTotals,
} from './types';

export class AiApi {
  constructor(private readonly client: LambforgeClient) {}

  /** Usage report, default the last 30 UTC days (= agents' `lf.usage.get`). */
  usage(options: UsageOptions = {}): Observable<AgentUsageReport> {
    return this.client.project$(AI_DOCS.usage, given(options), 'projectAgentUsage');
  }

  /** What each conversation cost, newest first (= agents' `lf.usage.conversations`). */
  conversations(options: ConversationUsageOptions = {}): Observable<Page<ConversationUsage>> {
    return this.client.project$(
      AI_DOCS.conversationUsage,
      given(options),
      'projectAgentConversationUsage',
    );
  }

  /** The usage as CSV, one row per group (= agents' `lf.usage.csv`). */
  csv(options: UsageCsvOptions): Observable<string> {
    return this.client.project$(AI_DOCS.usageCsv, given(options), 'projectAgentUsageCsv');
  }

  /**
   * Customer budgets (list price, the project's currency): per visitor,
   * a default for every visitor, or per session tag (= agents' `lf.budgets`).
   */
  readonly budgets = {
    list: (): Observable<AgentBudget[]> =>
      this.client.project$(AI_DOCS.budgets, {}, 'agentBudgets'),
    /** create or replace the budget of that scope + target */
    set: (budget: AgentBudgetInput): Observable<AgentBudget> =>
      this.client.project$(AI_DOCS.setBudget, { budget }, 'setAgentBudget'),
    delete: (id: string): Observable<boolean> =>
      this.client.project$(AI_DOCS.deleteBudget, { id }, 'deleteAgentBudget'),
    /** the budget windows that apply to a visitor and / or tags, with what is left */
    status: (
      options: { subject?: string; tags?: Record<string, string> } = {},
    ): Observable<AgentBudgetStatus> =>
      this.client.project$(AI_DOCS.budgetStatus, given(options), 'agentBudgetStatus'),
  };
}
