/**
 * Public types of @lambforge/agent-chat. Hand-written on purpose: the
 * element is built with @rhtml/component + @rxdi/lit-html + a redux store,
 * all bundled into the package - their types must not leak to your app.
 * `test/public-types.check.ts` keeps this file in sync with the element.
 */
import type { AgentClient, AgentErrorCode, AgentUsageReport, SessionToken } from '@lambforge/agents';
import type { Observable } from 'rxjs';

export declare const TAG = 'lambforge-agent-chat';

/** Every text the chat shows - override any with `.strings`. */
export interface ChatStrings {
  title: string;
  open: string;
  close: string;
  newChat: string;
  placeholder: string;
  send: string;
  stop: string;
  thinking: string;
  /** under "thinking" while the agent runs tools it does not name */
  checking: string;
  /** before the tool's name, when the agent shows tool details */
  lookingAt: string;
  connecting: string;
  pickAgent: string;
  usedTools: string;
  verifying: string;
  /** the paperclip (agents that take files) */
  attach: string;
  /** the list of picked files */
  attached: string;
  removeFile: string;
  /** sent as the message when the visitor sends files without text */
  filesOnly: string;
  /** thumbs on an answer (agents that take ratings) */
  helpful: string;
  notHelpful: string;
  /** the box after a thumbs down */
  whatWentWrong: string;
  sendFeedback: string;
  skipFeedback: string;
  thanks: string;
  /** after the token count under an answer (show-cost) */
  tokens: string;
  errors: Record<AgentErrorCode | 'default', string>;
}

export declare const LOCALES: Record<string, ChatStrings>;

/** The locale's strings (by language, `bg-BG` -> `bg`) with overrides. */
export declare function stringsFor(
  locale: string | null | undefined,
  overrides?: Partial<ChatStrings>,
): ChatStrings;

export declare const HOSTED_TURNSTILE_URL: string;

/** A Cloudflare Turnstile token: your own widget (sitekey) or the hosted page. */
export declare function turnstileToken(opts: {
  host: HTMLElement;
  sitekey?: string | null;
  hostedUrl?: string | null;
}): Promise<string>;

export interface AgentChatAnswerDetail {
  text: string;
  agent: string;
  conversationId: string;
}

/** The events of <lambforge-agent-chat> (`error` here is a CustomEvent, not the DOM ErrorEvent). */
export interface AgentChatEventMap {
  /** the drawer opened or closed */
  'open-change': CustomEvent<{ open: boolean }>;
  /** an answer is complete */
  answer: CustomEvent<AgentChatAnswerDetail>;
  error: CustomEvent<{ code: AgentErrorCode | string }>;
}

/**
 * A chat with your Lambforge agent.
 *
 * @customElement lambforge-agent-chat
 * @fires open-change - `{ open }`
 * @fires answer - `{ text, agent, conversationId }`
 * @fires error - `{ code }`
 */
export declare class LambforgeAgentChat extends HTMLElement {
  /** drawer only: the panel is open */
  open: boolean;
  /** drawer (launcher + panel) | inline | fullscreen */
  mode: 'drawer' | 'inline' | 'fullscreen';
  position: 'bottom-right' | 'bottom-left';
  theme: 'light' | 'dark';
  /** preferred agent (id or name) */
  agent: string;
  /** only these agents (comma list of ids or names); a picker when > 1 */
  agents: string;
  /** `en`, `bg` (default: the page's `lang`) */
  locale: string;
  /** the header text, attribute `title` (default: the agent's name) */
  heading: string;
  /** API base URL (default https://api.lambforge.com) */
  url: string;
  /** attribute `publishable-key`: anonymous visitors of a public page */
  publishableKey: string;
  /** attribute `token-url`: your endpoint answering `{ token, expiresAt }` */
  tokenUrl: string;
  /** attribute `turnstile-sitekey`: your own Turnstile widget */
  turnstileSitekey: string;
  /** attribute `turnstile-url`: another hosted Turnstile page */
  turnstileUrl: string;
  /**
   * attribute `show-cost`: under each answer what it cost,
   * "€0.0042 · 1,234 tokens · model" - when the `done` event carries a
   * cost (the dashboard preview).
   */
  showCost: boolean;
  /** An AgentClient you built yourself (wins over the attributes). */
  client?: AgentClient;
  /** Your token source, when not using `token-url`. */
  getToken?: () => Promise<SessionToken | string> | SessionToken | string;
  /** Override any text (see ChatStrings). */
  strings: Partial<ChatStrings>;
  /** The texts in use (locale + overrides). */
  readonly t: ChatStrings;
  /** Switch to another agent of the session. */
  pick(agentId: string): void;
  /** Start a new conversation. */
  startOver(): void;
  /** Add files to the next message (agents whose owner allows files). */
  attach(files: File[] | FileList | null | undefined): void;
  /** Remove a picked file (by its position). */
  detach(index: number): void;
  /** Open or close the drawer. */
  setOpen(open: boolean): void;

  addEventListener<K extends keyof AgentChatEventMap>(
    type: K,
    listener: (this: LambforgeAgentChat, ev: AgentChatEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener<K extends Exclude<keyof HTMLElementEventMap, keyof AgentChatEventMap>>(
    type: K,
    listener: (this: LambforgeAgentChat, ev: HTMLElementEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener<K extends keyof AgentChatEventMap>(
    type: K,
    listener: (this: LambforgeAgentChat, ev: AgentChatEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener<K extends Exclude<keyof HTMLElementEventMap, keyof AgentChatEventMap>>(
    type: K,
    listener: (this: LambforgeAgentChat, ev: HTMLElementEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

/** Money in the locale (`€0.0042`: up to 4 decimals below 1). */
export declare function formatMoney(amount: number, currency: string, locale?: string): string;
export declare function formatNumber(value: number, locale?: string): string;

// ------------------------------------------------ <lambforge-agent-usage>

export declare const USAGE_TAG = 'lambforge-agent-usage';

/** Every text <lambforge-agent-usage> shows - override any with `.strings`. */
export interface UsageStrings {
  title: string;
  cost: string;
  conversations: string;
  /** model calls (one answer can take several) */
  requests: string;
  tokens: string;
  perDay: string;
  models: string;
  agents: string;
  model: string;
  agent: string;
  loading: string;
  /** a report without any usage */
  empty: string;
  error: string;
}

export declare const USAGE_LOCALES: Record<string, UsageStrings>;

export declare function usageStringsFor(
  locale: string | null | undefined,
  overrides?: Partial<UsageStrings>,
): UsageStrings;

/** Your loader of the report (it calls your server, which calls lf.usage.get). */
export type UsageReportSource = (options: {
  days: number;
}) => AgentUsageReport | Promise<AgentUsageReport> | Observable<AgentUsageReport>;

/** The events of <lambforge-agent-usage> (`error` here is a CustomEvent). */
export interface AgentUsageEventMap {
  /** a report is shown */
  load: CustomEvent<{ report: AgentUsageReport }>;
  error: CustomEvent<{ code: string; message: string }>;
}

/**
 * What your agents cost, on your own page: totals, a bar per day, models
 * and agents. The report comes from YOUR server (`lf.usage.get()` with a
 * `usage:read` key): `usage-url`, `.report` or `.getReport`.
 *
 * @customElement lambforge-agent-usage
 * @fires load - `{ report }`
 * @fires error - `{ code, message }`
 */
export declare class LambforgeAgentUsage extends HTMLElement {
  /** attribute `usage-url`: GET, answers the report as JSON (`?days=N` is added) */
  usageUrl: string;
  /** the window asked for, default 30 */
  days: number;
  theme: 'light' | 'dark';
  /** `en`, `bg` (default: the page's `lang`) */
  locale: string;
  /** a report you already have (wins over the other sources) */
  report?: AgentUsageReport;
  /** your loader, when not using `usage-url` */
  getReport?: UsageReportSource;
  /** Override any text (see UsageStrings). */
  strings: Partial<UsageStrings>;
  /** The texts in use (locale + overrides). */
  readonly t: UsageStrings;
  /** Load the report again. */
  reload(): void;

  addEventListener<K extends keyof AgentUsageEventMap>(
    type: K,
    listener: (this: LambforgeAgentUsage, ev: AgentUsageEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener<K extends Exclude<keyof HTMLElementEventMap, keyof AgentUsageEventMap>>(
    type: K,
    listener: (this: LambforgeAgentUsage, ev: HTMLElementEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener<K extends keyof AgentUsageEventMap>(
    type: K,
    listener: (this: LambforgeAgentUsage, ev: AgentUsageEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener<K extends Exclude<keyof HTMLElementEventMap, keyof AgentUsageEventMap>>(
    type: K,
    listener: (this: LambforgeAgentUsage, ev: HTMLElementEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

declare global {
  interface HTMLElementTagNameMap {
    'lambforge-agent-chat': LambforgeAgentChat;
    'lambforge-agent-usage': LambforgeAgentUsage;
  }
}
