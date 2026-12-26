import type { WebhookMessage, WebhookSender } from '../../src/ports/webhook-sender.ts';

/** A `WebhookSender` that keeps what it was given, so no test reaches a real address. */
export interface RecordingSender extends WebhookSender {
  readonly messages: WebhookMessage[];
  /** The code each next message fails with, first to last; null, or none left, lets it through. */
  readonly failWith: (string | null)[];
}

export function createRecordingSender(): RecordingSender {
  const messages: WebhookMessage[] = [];
  const failWith: (string | null)[] = [];
  return {
    messages,
    failWith,
    send(message) {
      messages.push(message);
      return Promise.resolve(failWith.shift() ?? null);
    },
  };
}
