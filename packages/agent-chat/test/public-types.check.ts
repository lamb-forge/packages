/**
 * Compile-time only (npm run lint): the hand-written public types
 * (types/index.d.ts) must describe the real element and helpers. A member
 * renamed or retyped in src without updating types/ fails here.
 */
import type * as Public from '../types/index';
import { LambforgeAgentChat } from '../src/element';
import { HOSTED_TURNSTILE_URL, turnstileToken } from '../src/turnstile';
import { ChatStrings, LOCALES, stringsFor, USAGE_LOCALES, UsageStrings, usageStringsFor } from '../src/strings';
import { formatMoney, formatNumber } from '../src/format';
import { LambforgeAgentUsage, USAGE_TAG } from '../src/usage-element';

type Own = Exclude<
  keyof Public.LambforgeAgentChat,
  keyof HTMLElement | 'addEventListener' | 'removeEventListener'
>;

export const element = (real: LambforgeAgentChat): Pick<Public.LambforgeAgentChat, Own> => real;
export const strings = (real: ChatStrings): Public.ChatStrings => real;
export const back = (pub: Public.ChatStrings): ChatStrings => pub;
export const helpers: {
  stringsFor: typeof Public.stringsFor;
  LOCALES: typeof Public.LOCALES;
  turnstileToken: typeof Public.turnstileToken;
  HOSTED_TURNSTILE_URL: typeof Public.HOSTED_TURNSTILE_URL;
} = { stringsFor, LOCALES, turnstileToken, HOSTED_TURNSTILE_URL };

type OwnUsage = Exclude<
  keyof Public.LambforgeAgentUsage,
  keyof HTMLElement | 'addEventListener' | 'removeEventListener'
>;
export const usageElement = (real: LambforgeAgentUsage): Pick<Public.LambforgeAgentUsage, OwnUsage> => real;
export const usageStrings = (real: UsageStrings): Public.UsageStrings => real;
export const usageBack = (pub: Public.UsageStrings): UsageStrings => pub;
export const usageHelpers: {
  usageStringsFor: typeof Public.usageStringsFor;
  USAGE_LOCALES: typeof Public.USAGE_LOCALES;
  USAGE_TAG: typeof Public.USAGE_TAG;
  formatMoney: typeof Public.formatMoney;
  formatNumber: typeof Public.formatNumber;
} = { usageStringsFor, USAGE_LOCALES, USAGE_TAG, formatMoney, formatNumber };
export const tagMap = (el: HTMLElementTagNameMap['lambforge-agent-usage']): Public.LambforgeAgentUsage => el as never;
