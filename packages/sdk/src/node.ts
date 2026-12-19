/**
 * Node only (`@lambforge/sdk/node`): check a webhook POST from Lambforge.
 * The implementation is `@lambforge/agents/node`'s (one signing scheme for
 * agent and billing events, plan 67 F); here it is typed with the billing
 * events too.
 */
import {
  signWebhook,
  verifyWebhook as verifyAgentsWebhook,
  VerifyWebhookOptions,
  WEBHOOK_HEADERS,
  WebhookHeaders,
} from '@lambforge/agents/node';

import { WebhookEvent } from './types';

export { signWebhook, VerifyWebhookOptions, WEBHOOK_HEADERS, WebhookHeaders };
export type {
  AllWebhookEventData,
  LambdaDeployEventData,
  PlatformNoticeEventData,
  PlatformWebhookEventType,
  WebhookEvent,
  WebhookEventData,
  WebhookEventType,
} from './types';

/**
 * HMAC-SHA256 (the webhook's secret) over `<timestamp>.<raw body>`,
 * compared in constant time, timestamp within `toleranceSeconds` (default
 * 300). Returns the event; throws a LambforgeError `webhook-invalid` (with
 * a hint) when anything is off - answer 400 then. Dedupe by `event.id`.
 * Pass the RAW body, not parsed JSON.
 */
export const verifyWebhook = (options: VerifyWebhookOptions): WebhookEvent =>
  verifyAgentsWebhook(options) as unknown as WebhookEvent;
