import { AgentUsageReport, UsageTotals } from './types';

/** A totals row with every number 0. */
export const zeroTotals = (): UsageTotals => ({
  totalTokens: 0,
  promptTokens: 0,
  completionTokens: 0,
  cachedTokens: 0,
  costAmount: 0,
  listCostAmount: 0,
  conversations: 0,
  requests: 0,
});

const DAY_MS = 86_400_000;
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * The report's `days` with every day from `from` to `to` (UTC), the
 * missing ones as zeros - what a chart needs. The server does the same with
 * `fillDays: true`; this is for reports that came without it. At most 400
 * days; a report without a valid window is returned as it is.
 */
export function fillUsageDays<R extends Pick<AgentUsageReport, 'from' | 'to' | 'days'>>(report: R): R {
  if (!isDay(report?.from) || !isDay(report?.to)) return report;
  const start = Date.parse(`${report.from}T00:00:00Z`);
  const end = Date.parse(`${report.to}T00:00:00Z`);
  if (!(end >= start) || (end - start) / DAY_MS > 400) return report;
  const byDate = new Map((report.days ?? []).map((d) => [d.date, d]));
  const days: AgentUsageReport['days'] = [];
  for (let t = start; t <= end; t += DAY_MS) {
    const date = new Date(t).toISOString().slice(0, 10);
    days.push(byDate.get(date) ?? { date, ...zeroTotals() });
  }
  return { ...report, days };
}
