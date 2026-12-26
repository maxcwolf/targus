import type { WebhookKind } from '@targus/core';

/** One message, ready to send. */
export interface WebhookMessage {
  readonly kind: WebhookKind;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** Sends messages to addresses reviewers typed. */
export interface WebhookSender {
  /**
   * Resolves to null when the receiver took the message, and else to the code of what went wrong
   * (`deliveryErrorText` of core). Never rejects, never follows a redirect, and gives up after 5
   * seconds.
   */
  send(message: WebhookMessage): Promise<string | null>;
}
