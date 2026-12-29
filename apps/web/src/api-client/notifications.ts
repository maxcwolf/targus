import {
  type CreateWebhookRequest,
  CreateWebhookResponse,
  GetCommentAccessResponse,
  GetNotificationsResponse,
  type UpdateWebhookRequest,
  WebhookResponse,
} from '@targus/core/browser';
import { z } from 'zod';

import { getJson, postJson, sendJson } from './http.ts';

function projectPath(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}`;
}

function webhookPath(projectId: string, webhookId: string): string {
  return `${projectPath(projectId)}/webhooks/${encodeURIComponent(webhookId)}`;
}

/** `GET /api/projects/:id/notifications`: the project's Slack channels and webhooks. */
export function getNotifications(projectId: string): Promise<GetNotificationsResponse> {
  return getJson(`${projectPath(projectId)}/notifications`, GetNotificationsResponse);
}

/** `GET /api/projects/:id/notifications/comment-access`: whether targus may comment on GitHub. */
export function getCommentAccess(projectId: string): Promise<GetCommentAccessResponse> {
  const path = `${projectPath(projectId)}/notifications/comment-access`;
  return getJson(path, GetCommentAccessResponse);
}

/** `POST /api/projects/:id/webhooks`: only this answer contains the secret of a generic one. */
export function createWebhook(
  projectId: string,
  webhook: CreateWebhookRequest,
): Promise<CreateWebhookResponse> {
  return postJson(`${projectPath(projectId)}/webhooks`, CreateWebhookResponse, webhook);
}

/** `PATCH /api/projects/:id/webhooks/:webhookId`: its name and events. */
export function updateWebhook(
  projectId: string,
  webhookId: string,
  changes: UpdateWebhookRequest,
): Promise<WebhookResponse> {
  return sendJson('PATCH', webhookPath(projectId, webhookId), WebhookResponse, changes);
}

/** `DELETE /api/projects/:id/webhooks/:webhookId`: nothing is sent there any more. */
export async function deleteWebhook(projectId: string, webhookId: string): Promise<void> {
  await sendJson('DELETE', webhookPath(projectId, webhookId), z.null());
}

/** `POST /api/projects/:id/webhooks/:webhookId/test`: the webhook's `lastDelivery` says how it went. */
export function testWebhook(projectId: string, webhookId: string): Promise<WebhookResponse> {
  return postJson(`${webhookPath(projectId, webhookId)}/test`, WebhookResponse);
}
