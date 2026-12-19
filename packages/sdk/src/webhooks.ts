/**
 * `@lambforge/sdk/webhooks`: project webhooks - Lambforge POSTs signed
 * events to your https endpoint, only the events the webhook picked
 * (agent events and billing events). Check them with `verifyWebhook` from
 * `@lambforge/sdk/node`. The API key needs `webhooks:manage`. At most 10
 * per project. Wire operations are the agent webhook ones (`agentWebhooks`,
 * ...): one list of webhooks for both.
 */
import { Observable } from 'rxjs';

import { given, LambforgeClient } from './client';
import { WEBHOOK_CATALOGUE_DOC, WEBHOOK_DOCS } from './documents';
import {
  CreatedWebhook,
  Page,
  Webhook,
  WebhookDelivery,
  WebhookDeliveryOptions,
  WebhookEventInfo,
  WebhookInput,
} from './types';

export { LambforgeClient, LambforgeOptions } from './client';
export type {
  AllWebhookEventData,
  BillingWebhookEventType,
  LambdaDeployEventData,
  PlatformNoticeEventData,
  PlatformWebhookEventType,
  CreatedWebhook,
  InvoiceEventData,
  Page,
  Webhook,
  WebhookDelivery,
  WebhookDeliveryOptions,
  WebhookEvent,
  WebhookEventData,
  WebhookEventInfo,
  WebhookEventType,
  WebhookInput,
} from './types';

export class WebhooksApi {
  constructor(private readonly client: LambforgeClient) {}

  list(): Observable<Webhook[]> {
    return this.client.project$(WEBHOOK_DOCS.webhooks, {}, 'agentWebhooks');
  }

  /** the `secret` (`whsec_...`) is shown only in this answer - store it */
  create(webhook: WebhookInput): Observable<CreatedWebhook> {
    return this.client.project$(WEBHOOK_DOCS.createWebhook, { webhook }, 'createAgentWebhook');
  }

  update(id: string, webhook: WebhookInput): Observable<Webhook> {
    return this.client.project$(WEBHOOK_DOCS.updateWebhook, { id, webhook }, 'updateAgentWebhook');
  }

  delete(id: string): Observable<boolean> {
    return this.client.project$(WEBHOOK_DOCS.deleteWebhook, { id }, 'deleteAgentWebhook');
  }

  /** a new secret (shown once); the old one stops at once */
  rotateSecret(id: string): Observable<CreatedWebhook> {
    return this.client.project$(WEBHOOK_DOCS.rotateWebhook, { id }, 'rotateAgentWebhookSecret');
  }

  /** sends a `webhook.test` event; emits its delivery */
  test(id: string): Observable<WebhookDelivery> {
    return this.client.project$(WEBHOOK_DOCS.testWebhook, { id }, 'testAgentWebhook');
  }

  /** recent deliveries (kept 30 days), newest first */
  deliveries(options: WebhookDeliveryOptions = {}): Observable<Page<WebhookDelivery>> {
    return this.client.project$(
      WEBHOOK_DOCS.webhookDeliveries,
      given(options),
      'agentWebhookDeliveries',
    );
  }

  /** send a delivery again (same event id) */
  redeliver(deliveryId: string): Observable<WebhookDelivery> {
    return this.client.project$(
      WEBHOOK_DOCS.redeliverWebhook,
      { deliveryId },
      'redeliverAgentWebhook',
    );
  }

  /** every event a webhook can pick, with its group and what it means */
  events(): Observable<WebhookEventInfo[]> {
    return this.client.call$(WEBHOOK_CATALOGUE_DOC, {}, 'webhookEventCatalogue');
  }
}
