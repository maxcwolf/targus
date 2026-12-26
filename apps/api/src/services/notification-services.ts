import type {
  CreateWebhookRequest,
  CreateWebhookResponse,
  GetCommentAccessResponse,
  GetNotificationsResponse,
  UpdateWebhookRequest,
  WebhookResponse,
} from '@targus/core';

import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import {
  createWebhook,
  deleteWebhook,
  getCommentAccess,
  getNotifications,
  testWebhook,
  updateWebhook,
} from './webhook.service.ts';

/** The use-cases of a project's notifications, part of `Services`. */
export interface NotificationServices {
  getNotifications(reviewer: Reviewer, projectId: string): Promise<GetNotificationsResponse>;
  getCommentAccess(reviewer: Reviewer, projectId: string): Promise<GetCommentAccessResponse>;
  createWebhook(
    reviewer: Reviewer,
    projectId: string,
    request: CreateWebhookRequest,
  ): Promise<CreateWebhookResponse>;
  updateWebhook(
    reviewer: Reviewer,
    projectId: string,
    webhookId: string,
    changes: UpdateWebhookRequest,
  ): Promise<WebhookResponse>;
  deleteWebhook(reviewer: Reviewer, projectId: string, webhookId: string): Promise<void>;
  testWebhook(reviewer: Reviewer, projectId: string, webhookId: string): Promise<WebhookResponse>;
}

export function bindNotificationServices(deps: ServiceDeps): NotificationServices {
  return {
    getNotifications: (reviewer, projectId) => getNotifications(deps, reviewer, projectId),
    getCommentAccess: (reviewer, projectId) => getCommentAccess(deps, reviewer, projectId),
    createWebhook: (reviewer, projectId, request) =>
      createWebhook(deps, reviewer, projectId, request),
    updateWebhook: (reviewer, projectId, webhookId, changes) =>
      updateWebhook(deps, reviewer, projectId, webhookId, changes),
    deleteWebhook: (reviewer, projectId, webhookId) =>
      deleteWebhook(deps, reviewer, projectId, webhookId),
    testWebhook: (reviewer, projectId, webhookId) =>
      testWebhook(deps, reviewer, projectId, webhookId),
  };
}
