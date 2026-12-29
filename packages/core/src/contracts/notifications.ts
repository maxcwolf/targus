import { z } from 'zod';

import { WebhookEventName } from '../notifications/event.ts';
import { DisplayName } from './project.ts';

/** The most webhooks a project may have. */
export const maxWebhooks = 5;

/** How a webhook's messages are written: for a Slack channel, or as signed JSON. */
export const WebhookKind = z.enum(['slack', 'generic']);
export type WebhookKind = z.infer<typeof WebhookKind>;

const Events = z
  .array(WebhookEventName)
  .min(1, 'choose at least one event')
  .refine((events) => new Set(events).size === events.length, 'an event is named twice');

/** Where a project's messages go. Its address and secret are never read back. */
export const Webhook = z.object({
  id: z.string().min(1),
  kind: WebhookKind,
  name: z.string().min(1),
  /** Enough of the address to tell one webhook from another. */
  maskedUrl: z.string(),
  events: Events,
  /** The login of the reviewer who added it. */
  createdBy: z.string().min(1),
  createdAt: z.iso.datetime(),
  /** Null until something was sent. `code` says why it failed (`deliveryErrorText`). */
  lastDelivery: z
    .object({ ok: z.boolean(), code: z.string().nullable(), at: z.iso.datetime() })
    .nullable(),
});
export type Webhook = z.infer<typeof Webhook>;

/** Whether targus could comment on the pull requests of the project's repository. */
export const CommentAccess = z.enum([
  'ready',
  /** The server has no GitHub App. */
  'not_configured',
  /** The App is suspended, or cannot see the repository. */
  'no_access',
  /** The account's owner has yet to accept the permission the App asks for. */
  'not_accepted',
  /** The App does not ask for the permission. */
  'not_requested',
  /** GitHub did not answer. */
  'unknown',
]);
export type CommentAccess = z.infer<typeof CommentAccess>;

/** `GET /api/projects/:id/notifications` response, the webhook added first in front. */
export const GetNotificationsResponse = z.object({ webhooks: z.array(Webhook) });
export type GetNotificationsResponse = z.infer<typeof GetNotificationsResponse>;

/**
 * `GET /api/projects/:id/notifications/comment-access` response. Apart from the webhooks, since
 * GitHub is asked for it and may take seconds.
 */
export const GetCommentAccessResponse = z.object({
  status: CommentAccess,
  /** The page of the App's installation on GitHub, where its owner can change what is missing. */
  settingsUrl: z.url().nullable(),
});
export type GetCommentAccessResponse = z.infer<typeof GetCommentAccessResponse>;

/** `POST /api/projects/:id/webhooks` request body. */
export const CreateWebhookRequest = z.object({
  kind: WebhookKind,
  name: DisplayName,
  url: z.string().trim().min(1).max(2048),
  events: Events,
});
export type CreateWebhookRequest = z.infer<typeof CreateWebhookRequest>;

/** `POST /api/projects/:id/webhooks` response. */
export const CreateWebhookResponse = z.object({
  webhook: Webhook,
  /** Signs the messages of a `generic` webhook; returned only here. Null for Slack. */
  secret: z.string().nullable(),
});
export type CreateWebhookResponse = z.infer<typeof CreateWebhookResponse>;

/** `PATCH /api/projects/:id/webhooks/:webhookId` request body: at least one of the two. */
export const UpdateWebhookRequest = z
  .strictObject({ name: DisplayName, events: Events })
  .partial()
  .refine((changes) => changes.name !== undefined || changes.events !== undefined, {
    message: 'name something to change',
  });
export type UpdateWebhookRequest = z.infer<typeof UpdateWebhookRequest>;

/** The answer to changing or testing a webhook: the webhook as it now is. */
export const WebhookResponse = z.object({ webhook: Webhook });
export type WebhookResponse = z.infer<typeof WebhookResponse>;
