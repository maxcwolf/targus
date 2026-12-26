import { webhookEventNames, type WebhookEventName, type WebhookKind } from '@targus/core';
import { z } from 'zod';

/** Where a project's messages go. The address and the secret stay on the server. */
export interface WebhookRecord {
  readonly id: string;
  readonly projectId: string;
  readonly kind: WebhookKind;
  readonly name: string;
  readonly url: string;
  /** Signs the messages of a `generic` webhook; null for Slack. */
  readonly secret: string | null;
  readonly events: readonly WebhookEventName[];
  /** The login of the reviewer who added it. */
  readonly createdBy: string;
  readonly createdAt: Date;
  /** How the last delivery ended: `ok` or the code of the error; null before the first. */
  readonly lastStatus: string | null;
  readonly lastAttemptAt: Date | null;
}

/** A webhook to store. */
export interface NewWebhook extends Omit<
  WebhookRecord,
  'createdBy' | 'lastStatus' | 'lastAttemptAt'
> {
  /** The id of the reviewer who adds it. */
  readonly createdBy: string;
}

export interface WebhookChanges {
  readonly name?: string | undefined;
  readonly events?: readonly WebhookEventName[] | undefined;
}

/** `project_webhooks`. A webhook is only ever found through its own project. */
export interface WebhookRepository {
  /** The project's webhooks, the one added first in front. */
  list(projectId: string): Promise<WebhookRecord[]>;
  /** Only what a build needs to know of them, in no set order. */
  listChannels(projectId: string): Promise<Pick<WebhookRecord, 'id' | 'kind'>[]>;
  find(projectId: string, id: string): Promise<WebhookRecord | null>;
  /** Store it, unless the project has `most` already, also when several are added at once. */
  create(webhook: NewWebhook, most: number): Promise<boolean>;
  /** Change what is not undefined. */
  update(projectId: string, id: string, changes: WebhookChanges): Promise<void>;
  /** Delete the webhook with what it was told and was still to be told. False when there is none. */
  remove(projectId: string, id: string): Promise<boolean>;
  /** Keep how a delivery ended, for the settings page. */
  noteDelivery(id: string, status: string, at: Date): Promise<void>;
}

/** The stored events of a webhook, without those an older or newer server knew. */
export function parseWebhookEvents(text: string): WebhookEventName[] {
  const names = z.array(z.string()).parse(JSON.parse(text));
  return webhookEventNames.filter((name) => names.includes(name));
}
