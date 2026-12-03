/**
 * Compile-time only (npm run lint): the hand-written public types
 * (types/index.d.ts) must describe the real element and helpers. A member
 * renamed or retyped in src without updating types/ fails here.
 */
import type * as Public from '../types/index';
import { LambforgeAgentChat } from '../src/element';
import { HOSTED_TURNSTILE_URL, turnstileToken } from '../src/turnstile';
import { ChatStrings, LOCALES, stringsFor } from '../src/strings';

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
