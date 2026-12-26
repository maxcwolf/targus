import {
  maskWebhookUrl,
  maxWebhooks,
  newWebhookErrorText,
  TargusError,
  webhookUrlProblem,
  type CreateWebhookRequest,
  type CreateWebhookResponse,
  type GetCommentAccessResponse,
  type GetNotificationsResponse,
  type NotificationEvent,
  type UpdateWebhookRequest,
  type Webhook,
  type WebhookResponse,
} from '@targus/core';

import { failureReason } from '../logging/request-log.ts';
import type { Project } from '../ports/project-repository.ts';
import type { WebhookRecord } from '../ports/webhook-repository.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import { requireProject, requireProjectWrite } from './project-access.service.ts';
import { sendToWebhook } from './webhook-message.ts';

type WebhookDeps = Pick<
  ServiceDeps,
  | 'clock'
  | 'config'
  | 'github'
  | 'ids'
  | 'log'
  | 'memberships'
  | 'projects'
  | 'tokens'
  | 'webhooks'
  | 'webhookSender'
>;

function toWebhook(record: WebhookRecord): Webhook {
  const { id, kind, name, url, events, createdBy, createdAt, lastStatus, lastAttemptAt } = record;
  const isOk = lastStatus === 'ok';
  return {
    id,
    kind,
    name,
    maskedUrl: maskWebhookUrl(kind, url),
    events: [...events],
    createdBy,
    createdAt: createdAt.toISOString(),
    lastDelivery:
      lastStatus === null || lastAttemptAt === null
        ? null
        : { ok: isOk, code: isOk ? null : lastStatus, at: lastAttemptAt.toISOString() },
  };
}

async function requireWebhook(
  deps: Pick<ServiceDeps, 'webhooks'>,
  { id }: Project,
  webhookId: string,
): Promise<WebhookRecord> {
  const webhook = await deps.webhooks.find(id, webhookId);
  if (webhook === null) throw new TargusError('not_found', `no webhook ${webhookId}`);
  return webhook;
}

/**
 * `GET /api/projects/:id/notifications/comment-access`: whether targus could comment on the
 * project's pull requests, asked live: nothing is stored.
 */
export async function getCommentAccess(
  deps: WebhookDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<GetCommentAccessResponse> {
  const { repo, org } = await requireProject(deps, reviewer, projectId);
  try {
    const { status, settingsUrl } = await deps.github.commentAccess(repo);
    const isMissing = status === 'ready' && org.installationId === null;
    if (!isMissing && status !== 'no_access') return { status, settingsUrl };
    return {
      status: 'no_access',
      settingsUrl: settingsUrl ?? deps.config.githubAppInstallUrl,
    };
  } catch (error) {
    deps.log.warn('comment_access_unchecked', { reason: failureReason(error) });
    return { status: 'unknown', settingsUrl: null };
  }
}

/** `GET /api/projects/:id/notifications`: where the project's messages go, without any secret. */
export async function getNotifications(
  deps: WebhookDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<GetNotificationsResponse> {
  const project = await requireProject(deps, reviewer, projectId);
  return { webhooks: (await deps.webhooks.list(project.id)).map(toWebhook) };
}

/** Send the test message; answers the code of what went wrong, or null. */
function sendTest(
  deps: WebhookDeps,
  { id, name, repo }: Project,
  webhook: Pick<WebhookRecord, 'kind' | 'url' | 'secret' | 'events'>,
): Promise<string | null> {
  const event: NotificationEvent = {
    type: 'webhook.test',
    timestamp: deps.clock.now().toISOString(),
    data: { project: { id, name, repo }, events: [...webhook.events] },
  };
  return sendToWebhook(deps, webhook, `msg_${deps.ids.next()}`, event);
}

const tooMany = () =>
  new TargusError(
    'conflict',
    `A project can have ${maxWebhooks} webhooks. Remove one to add another.`,
  );

/**
 * `POST /api/projects/:id/webhooks`. A Slack webhook is tried first, and not stored when Slack
 * refuses it: nobody then has to clean up after a wrong paste. A generic one is stored at once, since
 * its receiver needs the secret before it can take a message.
 */
export async function createWebhook(
  deps: WebhookDeps,
  reviewer: Reviewer,
  projectId: string,
  { kind, name, url, events }: CreateWebhookRequest,
): Promise<CreateWebhookResponse> {
  const project = await requireProjectWrite(deps, reviewer, projectId);
  const problem = webhookUrlProblem(kind, url, deps.config.publicUrl);
  if (problem !== null) throw new TargusError('bad_request', problem);
  // Before Slack is sent anything. Of several requests at once, `create` turns down those too many.
  if ((await deps.webhooks.listChannels(project.id)).length >= maxWebhooks) throw tooMany();
  const secret = kind === 'generic' ? deps.tokens.webhookSecret() : null;
  const code =
    kind === 'slack' ? await sendTest(deps, project, { kind, url, secret, events }) : null;
  if (code !== null) throw new TargusError('bad_request', newWebhookErrorText(code));
  const id = deps.ids.next();
  const createdAt = deps.clock.now();
  const createdBy = reviewer.user.id;
  const webhook = { id, projectId: project.id, kind, name, url, secret, events, createdAt };
  if (!(await deps.webhooks.create({ ...webhook, createdBy }, maxWebhooks))) throw tooMany();
  if (kind === 'slack') await deps.webhooks.noteDelivery(id, 'ok', createdAt);
  return { webhook: toWebhook(await requireWebhook(deps, project, id)), secret };
}

/** `PATCH /api/projects/:id/webhooks/:webhookId`: its name and events. The address stays. */
export async function updateWebhook(
  deps: WebhookDeps,
  reviewer: Reviewer,
  projectId: string,
  webhookId: string,
  changes: UpdateWebhookRequest,
): Promise<WebhookResponse> {
  const project = await requireProjectWrite(deps, reviewer, projectId);
  await deps.webhooks.update(project.id, webhookId, changes);
  return { webhook: toWebhook(await requireWebhook(deps, project, webhookId)) };
}

/** `DELETE /api/projects/:id/webhooks/:webhookId`: nothing is sent there any more. */
export async function deleteWebhook(
  deps: WebhookDeps,
  reviewer: Reviewer,
  projectId: string,
  webhookId: string,
): Promise<void> {
  const project = await requireProjectWrite(deps, reviewer, projectId);
  if (await deps.webhooks.remove(project.id, webhookId)) return;
  throw new TargusError('not_found', `no webhook ${webhookId}`);
}

/** `POST /api/projects/:id/webhooks/:webhookId/test`: send a message now, and say how it went. */
export async function testWebhook(
  deps: WebhookDeps,
  reviewer: Reviewer,
  projectId: string,
  webhookId: string,
): Promise<WebhookResponse> {
  const project = await requireProjectWrite(deps, reviewer, projectId);
  const webhook = await requireWebhook(deps, project, webhookId);
  const code = await sendTest(deps, project, webhook);
  await deps.webhooks.noteDelivery(webhook.id, code ?? 'ok', deps.clock.now());
  return { webhook: toWebhook(await requireWebhook(deps, project, webhookId)) };
}
