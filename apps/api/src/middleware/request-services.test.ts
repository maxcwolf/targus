import { CreateBuildResponse } from '@targus/core';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { appWith, createTestProject, postJson } from '../../test/support/api.ts';
import { prBuildRequest, resultsRequest, sha, storyResult } from '../../test/support/fixtures.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { createCapturingLogger, fakeObservability } from '../../test/support/logs.ts';
import { signIn } from '../../test/support/session.ts';
import { createRecordingSender } from '../../test/support/webhook-sender.ts';
import { hookUrl } from '../../test/support/webhooks.ts';
import type { AppDeps } from '../composition.ts';
import type { NewWebhook } from '../ports/webhook-repository.ts';
import { createImageRepository } from '../repositories/image.repository.ts';
import { createNotificationRepository } from '../repositories/notification.repository.ts';
import { createWebhookRepository } from '../repositories/webhook.repository.ts';

/** An app that keeps the work it was asked to do later, and a build of it that waits for results. */
async function world(overrides: Partial<AppDeps> = {}) {
  const deferred: (() => Promise<void>)[] = [];
  const logger = createCapturingLogger();
  const webhookSender = createRecordingSender();
  const defer: AppDeps['defer'] = (work) => {
    deferred.push(work);
  };
  const app = appWith({ defer, webhookSender, ...overrides }, fakeObservability(logger));
  const { project, token } = await createTestProject();
  const { user } = await signIn('octocat');
  const webhook: NewWebhook = {
    id: `webhook-of-${project.id}`,
    projectId: project.id,
    kind: 'generic',
    name: 'Example',
    url: hookUrl,
    secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    events: ['build.needs_review'],
    createdBy: user.id,
    createdAt: new Date(0),
  };
  await createWebhookRepository(env.DB).create(webhook, 1);
  const created = await postJson('/api/builds', token, prBuildRequest(sha('a')), app);
  const { build } = CreateBuildResponse.parse(await created.json());
  const results = [storyResult('a')];
  await markUploaded(createImageRepository(env.DB), project.id, results);
  const submit = () =>
    postJson(`/api/builds/${build.id}/results`, token, resultsRequest(results), app);
  const jobLines = () =>
    logger.lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter(({ event }) => event === 'job');
  return { deferred, logger, webhookSender, submit, jobLines };
}

describe('requestServices', () => {
  it('sends the messages of a request once it has been answered, without a line for it', async () => {
    const { deferred, webhookSender, submit, jobLines } = await world();
    expect(deferred).toEqual([]);

    expect((await submit()).status).toBe(200);
    expect(webhookSender.messages).toEqual([]);
    expect(deferred).toHaveLength(1);

    await deferred[0]?.();
    expect(webhookSender.messages).toHaveLength(1);
    expect(jobLines()).toEqual([]);
  });

  it('writes a line of its own, with the id of the request, when sending goes wrong', async () => {
    const webhooks = {
      ...createWebhookRepository(env.DB),
      noteDelivery: () => Promise.reject(new Error('no room')),
    };
    const { deferred, logger, submit, jobLines } = await world({ webhooks });
    await submit();
    await deferred[0]?.();

    expect(jobLines()).toEqual([
      {
        level: 'warn',
        event: 'job',
        job: 'deliver-notifications',
        requestId: logger.entries.at(-1)?.requestId,
        durationMs: 0,
        counts: { messages: 1 },
        warnings: [{ event: 'notification_delivery_failed', reason: 'no room' }],
      },
    ]);
  });

  it('writes why nothing could be sent at all, and never rejects', async () => {
    const notifications = {
      ...createNotificationRepository(env.DB),
      claimDue: () => Promise.reject(new Error('no database')),
    };
    const { deferred, submit, jobLines } = await world({ notifications });
    await submit();

    await expect(deferred[0]?.()).resolves.toBeUndefined();
    expect(jobLines()).toMatchObject([{ level: 'error', error: { message: 'no database' } }]);
  });
});
