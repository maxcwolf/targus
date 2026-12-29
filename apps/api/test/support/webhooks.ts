import { maxWebhooks, NotificationEvent } from '@targus/core';

import type { NewWebhook } from '../../src/ports/webhook-repository.ts';
import { deliverProjectNotifications } from '../../src/services/deliver-notifications.ts';
import type { TestDeps } from './in-memory.ts';
import { reviewedProject } from './reviews.ts';

/** Where the test webhooks send to; nothing is ever sent for real. */
export const hookUrl = 'https://hook.example.com/targus';
export const slackUrl = 'https://hooks.slack.com/services/T000/B000/not-a-real-one';

type Setup = Awaited<ReturnType<typeof reviewedProject>>;

/** Store a webhook of the project, one that asks for every event unless told otherwise. */
export async function addWebhook(
  { deps, project, octocat }: Pick<Setup, 'deps' | 'project' | 'octocat'>,
  overrides: Partial<NewWebhook> = {},
): Promise<string> {
  const id = overrides.id ?? `webhook-${String(deps.webhooks.all.length + 1)}`;
  const webhook: NewWebhook = {
    id,
    projectId: project.id,
    kind: 'generic',
    name: 'Example',
    url: hookUrl,
    secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    events: ['build.needs_review', 'build.failed', 'build.reviewed', 'comment.added'],
    createdBy: octocat.user.id,
    createdAt: deps.clock.now(),
    ...overrides,
  };
  await deps.webhooks.create(webhook, maxWebhooks);
  return id;
}

/** A project with one webhook that asks for everything. */
export async function notifiedProject(key: string, ...rest: readonly [Setup['github']?]) {
  const setup = await reviewedProject(key, ...rest);
  await addWebhook(setup);
  return setup;
}

/** Send what is due, and answer the events that went out by it. */
export async function deliver(deps: TestDeps, projectId: string): Promise<NotificationEvent[]> {
  const before = deps.webhookSender.messages.length;
  await deliverProjectNotifications(deps, projectId);
  return deps.webhookSender.messages
    .slice(before)
    .map(({ body }) => NotificationEvent.parse(JSON.parse(body)));
}

/** An event in short: what happened to which build. */
export function inShort(event: NotificationEvent): string {
  if (event.type === 'webhook.test') return event.type;
  const { build } = event.data;
  const outcome = 'outcome' in event.data ? ` ${event.data.outcome}` : '';
  return `#${String(build.number)} ${event.type}${outcome}`;
}
