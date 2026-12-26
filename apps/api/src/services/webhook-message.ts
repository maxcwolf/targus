import { slackMessage, webhookUrlProblem, type NotificationEvent } from '@targus/core';

import { signatureHeaders } from '../lib/webhook-signature.ts';
import type { WebhookRecord } from '../ports/webhook-repository.ts';
import type { ServiceDeps } from './deps.ts';

type SendDeps = Pick<ServiceDeps, 'clock' | 'config' | 'webhookSender'>;

/**
 * Send `event` to a webhook as message `id`, and answer the code of what went wrong, or null. The
 * address is checked every time: the rules may have changed since it was stored.
 */
export async function sendToWebhook(
  deps: SendDeps,
  { kind, url, secret }: Pick<WebhookRecord, 'kind' | 'url' | 'secret'>,
  id: string,
  event: NotificationEvent,
): Promise<string | null> {
  if (webhookUrlProblem(kind, url, deps.config.publicUrl) !== null) return 'bad_url';
  const body = JSON.stringify(kind === 'slack' ? slackMessage(event) : event);
  const at = deps.clock.now();
  const headers = secret === null ? {} : await signatureHeaders(secret, { id, at, body });
  return deps.webhookSender.send({ kind, url, headers, body });
}
