/**
 * Types of @lambforge/sdk. The AI, webhook and agent shapes ARE the ones of
 * `@lambforge/agents` (re-exported), so code moves between the packages by
 * changing the import.
 */
import type {
  AgentWebhook,
  AgentWebhookDelivery,
  AgentWebhookInput,
  CreatedAgentWebhook,
  WebhookEventData as AgentWebhookEventData,
  WebhookEventType as AgentWebhookEventType,
} from '@lambforge/agents';

export type {
  AgentBudget,
  AgentBudgetInput,
  AgentBudgetStatus,
  AgentBudgetWindow,
  AgentSessionOptions,
  AgentUsageReport,
  AgentWebhook,
  AgentWebhookDelivery,
  AgentWebhookInput,
  BudgetEventData,
  IntegrationOptions,
  ConversationUsage,
  ConversationUsageOptions,
  CreatedAgentWebhook,
  CreateSessionInput,
  EmbeddingOptions,
  EmbeddingsResult,
  EmbedAgent,
  Page,
  ProjectAgent,
  SessionToken,
  UsageCsvGroupBy,
  UsageCsvOptions,
  UsageOptions,
  UsageTotals,
  WebhookDeliveryOptions,
  WebhookKind,
  WebhookTokenUsage,
} from '@lambforge/agents';

// ------------------------------------------------------------------ key

/** What the API key is (`currentKey`, contract v1). */
export interface KeyInfo {
  keyId: string;
  /** the key's project - every call goes to it */
  projectId: string;
  /** `INTEGRATION` = a project API key; `AGENT_KEY` = an older secret agent key */
  role: 'AGENT_KEY' | 'INTEGRATION';
  scopes: string[];
  /** limited to these agents (empty = every agent of the project) */
  agents: string[];
  /** a server-side key (always true for API keys) */
  secret: boolean;
}

// -------------------------------------------------------------- billing

/** The parts of a bill (what each `kind` holds). */
export type BillSectionKind =
  | 'plan'
  | 'shared'
  | 'cluster'
  | 'ai'
  | 'storage'
  | 'domains'
  | 'plugins'
  | 'platform';

export interface BillRow {
  product: string;
  /** the lambda / plugin / cluster the row is about */
  name?: string | null;
  /** null on a row that is not a quantity ("Adjustment") */
  quantity: number | null;
  unit: string | null;
  /** null when the row has no single rate ("Not itemised", "Adjustment",
      CPU + RAM sums, rows the plan covers) - show "-", never assume a number */
  unitPrice: number | null;
  amount: number;
}

export interface BillSection {
  kind: BillSectionKind | string;
  amount: number;
  rows: BillRow[];
}

export interface BillAddon {
  key: string;
  name: string;
  amount: number;
}

export interface BillPlan {
  /** null when the project has no plan */
  tierKey: string | null;
  name: string | null;
  monthlyFee: number;
  addons: BillAddon[];
}

/** What the plan includes and how much of it is used. */
export interface BillIncluded {
  resource: 'cpu' | 'memory' | 'storage' | 'invocations' | 'aiTokens' | string;
  included: number;
  used: number;
  unit: string;
}

/** A discount agreed for the project (`ProjectBill.discount`): whole
    months `fromMonth`..`toMonth` (YYYY-MM, toMonth null = until changed). */
export interface BillDiscount {
  percent: number;
  /** all = plan fee, add-ons and usage above the included usage */
  scope: 'all' | 'plan' | 'usage';
  /** the text on the invoice line */
  label: string | null;
  fromMonth: string;
  toMonth: string | null;
}

/**
 * The bill of one month (`projectBill`). Every amount is what you pay
 * (in `currency`), never Lambforge's own cost - and exact in cents that add
 * up: rows -> their section, the metered sections (all but `plan` and
 * `platform`) -> `monthToDate`, all sections -> the charge before credits.
 * Show the numbers as they are; never round or re-sum them.
 */
export interface ProjectBill {
  currency: string;
  periodStart: string;
  periodEnd: string;
  plan: BillPlan;
  sections: BillSection[];
  included: BillIncluded[];
  /** the metered usage before the plan's included usage */
  usageAmount: number;
  markupAmount: number;
  /** the month's discount (a price agreement), deducted before credits and
      tax; 0 when none */
  discountAmount: number;
  /** the discount that applies to this month, null when none */
  discount: BillDiscount | null;
  creditsAmount: number;
  taxAmount: number;
  /** after the plan, included usage and credits; before tax */
  subtotal: number;
  /** what the invoice charges (subtotal + tax) */
  total: number;
  /** true while the month is open (the invoice is not issued yet) */
  estimate: boolean;
  /** what the metered services cost so far (= the metered sections) */
  monthToDate: number;
  /** what the whole month will cost at this pace */
  forecast: number;
  /** the project's monthly spend limit (null = none) */
  spendLimit?: number | null;
  /** monthToDate as % of spendLimit */
  usedPercent?: number | null;
  /** the project is paused because the spend limit was reached */
  paused: boolean;
}

export interface CostSectionAmount {
  kind: BillSectionKind | string;
  amount: number;
}

export interface DailyCost {
  /** `YYYY-MM-DD` (UTC) */
  date: string;
  total: number;
  sections: CostSectionAmount[];
}

export interface MonthlyCost {
  /** `YYYY-MM` */
  month: string;
  total: number;
  sections: CostSectionAmount[];
  /** the month's invoice (null for the current month) */
  invoiceStatus?: InvoiceStatus | string | null;
}

export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'void';

export interface ProjectInvoice {
  id: string;
  number?: string | null;
  /** `YYYY-MM-DD`; null on an invoice without a billing period */
  periodStart: string | null;
  periodEnd: string | null;
  status: InvoiceStatus | string | null;
  total: number;
  currency: string;
  /** the PDF (a link that works for a while - fetch it when you need it) */
  pdfUrl?: string | null;
  issuedAt?: string | null;
  paidAt?: string | null;
}

export interface InvoicePage {
  items: ProjectInvoice[];
  /** pass as `after` for the next page; null = no more */
  nextCursor?: string | null;
}

export interface BillCurrentOptions {
  /** `YYYY-MM`; default the current month */
  month?: string;
}

export interface CostDailyOptions {
  /** `YYYY-MM-DD` (UTC), first day (default: the server's - the current period) */
  from?: string;
  /** `YYYY-MM-DD` (UTC), last day - at most 400 days after `from` (default today) */
  to?: string;
  /** every day in the window, the ones without cost as zeros */
  fillDays?: boolean;
}

export interface CostMonthlyOptions {
  /** how many months back, the current one included (default 12, max 24) */
  months?: number;
}

export interface InvoiceOptions {
  /** default: the server's */
  limit?: number;
  /** `nextCursor` of the previous page */
  after?: string;
}

export type BillCsvGroupBy = 'day' | 'month' | 'section' | 'service';

export interface BillCsvOptions {
  /** `YYYY-MM-DD` (UTC) (default: the server's - the current period) */
  from?: string;
  /** `YYYY-MM-DD` (UTC) (default today) */
  to?: string;
  groupBy: BillCsvGroupBy;
}

// ------------------------------------------------------------- webhooks

/** Billing events (plan 68 V5) on top of the agent events. */
export type BillingWebhookEventType =
  | 'billing.threshold'
  | 'plan.limit.near'
  | 'billing.invoice.issued'
  | 'billing.invoice.paid';

/** Plan 82: events of the whole platform (deployments, runtime, clusters,
    databases, domains, limits, security, advice) - query
    `webhookEventCatalogue` for the descriptions. */
export type PlatformWebhookEventType =
  | 'lambda.build.succeeded'
  | 'lambda.build.failed'
  | 'lambda.deploy.ready'
  | 'lambda.deploy.failed'
  | 'lambda.deploy.rolledback'
  | 'lambda.restarting'
  | 'log.alert'
  | 'runtime.alert'
  | 'cluster.ready'
  | 'cluster.down'
  | 'cluster.node.down'
  | 'cluster.node.recovered'
  | 'cluster.operation.finished'
  | 'cluster.operation.failed'
  | 'cluster.alert'
  | 'plugin.backup.failed'
  | 'plugin.restore.succeeded'
  | 'volume.filling'
  | 'volume.grown'
  | 'volume.grow_refused'
  | 'database.sync.failed'
  | 'domain.verified'
  | 'domain.active'
  | 'domain.moved'
  | 'domain.claim.expired'
  | 'domain.update'
  | 'quota.denied'
  | 'storage.near'
  | 'quota.alert'
  | 'billing.spend_limit.reached'
  | 'plan.changed'
  | 'promotion.redeemed'
  | 'security.incident'
  | 'security.edge'
  | 'security.alert'
  | 'advice.critical';

/** Every event a project webhook can pick (+ `webhook.test`). */
export type WebhookEventType =
  | AgentWebhookEventType
  | BillingWebhookEventType
  | PlatformWebhookEventType;

/** Plan 82: a deployment event of a lambda. */
export interface LambdaDeployEventData {
  lambda: string;
  lambdaId: string | null;
  /** the package suffix of the new version */
  version: string | null;
  /** lambda.deploy.rolledback: the version running again */
  rolledBackTo?: string | null;
  /** lambda.deploy.rolledback: why the new version did not start */
  reason?: string | null;
  occurredAt: string | null;
  /** the lambda in the dashboard */
  link: string;
}

/** Plan 82: a platform notice (runtime, clusters, databases, domains,
    limits, security, advice). Security events carry no description. */
export interface PlatformNoticeEventData {
  title: string;
  description?: string;
  severity: 'info' | 'success' | 'warning' | 'critical';
  resource: { kind: string | null; name: string | null } | null;
  /** where to look in the dashboard */
  link: string | null;
  /** the platform's own name of the notice */
  source: string;
  [key: string]: unknown;
}

type DeployEvents =
  | 'lambda.build.succeeded'
  | 'lambda.build.failed'
  | 'lambda.deploy.ready'
  | 'lambda.deploy.failed'
  | 'lambda.deploy.rolledback';

/** A webhook's settings - `events` may name agent and billing events. */
export interface WebhookInput extends Omit<AgentWebhookInput, 'events'> {
  /** only these events are built and sent (nothing else) */
  events?: WebhookEventType[];
}

export type Webhook = AgentWebhook;
export type WebhookDelivery = AgentWebhookDelivery;
export type CreatedWebhook = CreatedAgentWebhook;

/** One row of `webhookEventCatalogue`. */
export interface WebhookEventInfo {
  event: WebhookEventType | string;
  /** `Agents`, `Billing`, ... - the dashboard's checkbox groups */
  group: string;
  /** plan 82: the group's id (`agents`, `deployments`, ...) - what a plan
      opens (entitlement `webhookEventGroups`) */
  groupId?: string;
  description: string;
}

export interface InvoiceEventData {
  invoiceId?: string;
  number?: string | null;
  periodStart?: string;
  periodEnd?: string;
  total?: number;
  currency?: string;
  pdfUrl?: string | null;
  [key: string]: unknown;
}

/** The data of each webhook event type (agent + billing). */
export interface WebhookEventData extends AgentWebhookEventData {
  /** 50 / 80 / 100 % of the monthly spend limit, once per month each */
  'billing.threshold': {
    percent: 50 | 80 | 100;
    monthToDate: number;
    spendLimit: number;
    currency: string;
    /** `YYYY-MM` */
    period: string;
  };
  /** an included resource of the plan reached 80 % */
  'plan.limit.near': {
    resource: BillIncluded['resource'];
    used: number;
    included: number;
    percent: number;
  };
  'billing.invoice.issued': InvoiceEventData;
  'billing.invoice.paid': InvoiceEventData;
}

/** The data of every event type, the platform's included (plan 82). */
export type AllWebhookEventData = WebhookEventData & {
  [K in DeployEvents]: LambdaDeployEventData;
} & {
  [K in Exclude<PlatformWebhookEventType, DeployEvents>]: PlatformNoticeEventData;
};

/** The POST body Lambforge sends to a webhook (what verifyWebhook returns). */
export type WebhookEvent = {
  [K in WebhookEventType]: {
    /** `evt_<24 hex>` - the same on every retry: dedupe by it */
    id: string;
    type: K;
    createdAt: string;
    projectId: string;
    data: AllWebhookEventData[K];
  };
}[WebhookEventType];
