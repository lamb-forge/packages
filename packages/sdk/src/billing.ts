/**
 * `@lambforge/sdk/billing`: what the project costs - the month's bill
 * (plan, infrastructure, AI, storage, domains, plugins), cost per day and
 * per month, invoices and CSV. The API key needs `billing:read`. Every
 * amount is what you pay, in the bill's `currency`.
 */
import { Observable } from 'rxjs';

import { given, LambforgeClient } from './client';
import { BILLING_DOCS } from './documents';
import {
  BillCsvGroupBy,
  BillCsvOptions,
  BillCurrentOptions,
  CostDailyOptions,
  CostMonthlyOptions,
  DailyCost,
  InvoiceOptions,
  InvoicePage,
  MonthlyCost,
  ProjectBill,
} from './types';

export { LambforgeClient, LambforgeOptions } from './client';
export type {
  BillAddon,
  BillCsvGroupBy,
  BillCsvOptions,
  BillCurrentOptions,
  BillDiscount,
  BillIncluded,
  BillPlan,
  BillRow,
  BillSection,
  BillSectionKind,
  CostDailyOptions,
  CostMonthlyOptions,
  CostSectionAmount,
  DailyCost,
  InvoiceOptions,
  InvoicePage,
  InvoiceStatus,
  MonthlyCost,
  ProjectBill,
  ProjectInvoice,
} from './types';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** a given day must be YYYY-MM-DD; a missing one is the server's default */
const badDays = (o: { from?: string; to?: string } | undefined) =>
  [o?.from, o?.to].some((d) => d !== undefined && d !== null && d !== '' && !DAY.test(d));
const MONTH = /^\d{4}-\d{2}$/;
const GROUP_BY: BillCsvGroupBy[] = ['day', 'month', 'section', 'service'];

export class BillingApi {
  constructor(private readonly client: LambforgeClient) {}

  /** The bill of a month (default the current one): month-to-date, forecast, sections, included. */
  current(options: BillCurrentOptions = {}): Observable<ProjectBill> {
    if (options.month !== undefined && !MONTH.test(options.month)) {
      return this.client.refuse('billing.current: month must be YYYY-MM');
    }
    return this.client.project$(BILLING_DOCS.bill, given({ month: options.month }), 'projectBill');
  }

  /** Cost per day (UTC) and section from `from` to `to` (at most 400 days). */
  daily(options: CostDailyOptions = {}): Observable<DailyCost[]> {
    if (badDays(options)) {
      return this.client.refuse('billing.daily: from and to must be YYYY-MM-DD');
    }
    return this.client.project$(
      BILLING_DOCS.daily,
      given({ from: options.from, to: options.to, fillDays: options.fillDays }),
      'projectCostDaily',
    );
  }

  /** Cost per month, oldest first: closed months from invoices + the current month (default 12, max 24). */
  monthly(options: CostMonthlyOptions = {}): Observable<MonthlyCost[]> {
    const months = options.months ?? 12;
    if (!Number.isInteger(months) || months < 1 || months > 24) {
      return this.client.refuse('billing.monthly: months must be 1-24');
    }
    return this.client.project$(BILLING_DOCS.monthly, { months }, 'projectCostMonthly');
  }

  /** Invoices, newest first, with a link to the PDF (pass `nextCursor` as `after`). */
  invoices(options: InvoiceOptions = {}): Observable<InvoicePage> {
    return this.client.project$(
      BILLING_DOCS.invoices,
      given({ limit: options.limit, after: options.after }),
      'projectInvoices',
    );
  }

  /**
   * The cost as CSV (CRLF, formula-safe): one row per day, month, section
   * or service between `from` and `to`.
   */
  csv(options: BillCsvOptions): Observable<string> {
    if (badDays(options)) {
      return this.client.refuse('billing.csv: from and to must be YYYY-MM-DD');
    }
    if (!GROUP_BY.includes(options?.groupBy)) {
      return this.client.refuse(`billing.csv: groupBy must be one of ${GROUP_BY.join(', ')}`);
    }
    return this.client.project$(
      BILLING_DOCS.csv,
      given({ from: options.from, to: options.to, groupBy: options.groupBy }),
      'projectBillCsv',
    );
  }
}
