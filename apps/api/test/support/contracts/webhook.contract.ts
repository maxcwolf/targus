import { maxWebhooks, type NotificationEvent } from '@targus/core';
import { describe, expect, it } from 'vitest';

import {
  pullRequestChannel,
  type NotificationRepository,
} from '../../../src/ports/notification-repository.ts';
import type { UserRepository } from '../../../src/ports/user-repository.ts';
import type { NewWebhook, WebhookRepository } from '../../../src/ports/webhook-repository.ts';
import { isForeignKeyViolation } from '../d1-semantics.ts';

export interface WebhookHarness {
  readonly repository: WebhookRepository;
  readonly notifications: NotificationRepository;
  readonly users: UserRepository;
  readonly seedProject: (key: string) => Promise<string>;
}

const at = new Date('2026-01-01T00:00:00.000Z');
let githubId = 9800;

async function seed({ users, seedProject }: WebhookHarness, key: string) {
  githubId += 1;
  const login = `login-${key}`;
  const user = await users.upsertByGithubId({
    id: `user-${key}`,
    githubId,
    login,
    avatarUrl: 'https://avatars.test/u',
    now: at,
  });
  const projectId = await seedProject(key);
  const webhook = (id: string, overrides: Partial<NewWebhook> = {}): NewWebhook => ({
    id: `${key}-${id}`,
    projectId,
    kind: 'generic',
    name: `Webhook ${id}`,
    url: 'https://hook.example.com/targus',
    secret: 'whsec_c2VjcmV0',
    events: ['build.needs_review', 'build.failed'],
    createdBy: user.id,
    createdAt: at,
    ...overrides,
  });
  return { projectId, login, webhook };
}

function describeStoring(name: string, harness: () => WebhookHarness): void {
  describe(name, () => {
    it('stores webhooks and lists them in the order they were added', async () => {
      const { repository, ...rest } = harness();
      const { projectId, login, webhook } = await seed({ repository, ...rest }, 'wh-list');
      const later = webhook('a', {
        createdAt: new Date(at.getTime() + 1),
        kind: 'slack',
        secret: null,
      });
      const first = webhook('b');
      await repository.create(later, maxWebhooks);
      await repository.create(first, maxWebhooks);

      const stored = { createdBy: login, lastStatus: null, lastAttemptAt: null };
      expect(await repository.list(projectId)).toEqual([
        { ...first, ...stored },
        { ...later, ...stored },
      ]);
      const channels = await repository.listChannels(projectId);
      expect(channels.sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual([
        { id: later.id, kind: 'slack' },
        { id: first.id, kind: 'generic' },
      ]);
      expect(await repository.list('project-none')).toEqual([]);
    });

    it('finds and changes a webhook only through its own project', async () => {
      const { repository, ...rest } = harness();
      const { projectId, webhook } = await seed({ repository, ...rest }, 'wh-own');
      const other = await seed({ repository, ...rest }, 'wh-foreign');
      const { id, name: before } = webhook('a');
      await repository.create(webhook('a'), maxWebhooks);

      await repository.update(other.projectId, id, { name: 'Taken' });
      expect(await repository.find(other.projectId, id)).toBeNull();
      expect(await repository.remove(other.projectId, id)).toBe(false);
      expect((await repository.find(projectId, id))?.name).toBe(before);

      await repository.update(projectId, id, { events: ['comment.added'] });
      await repository.update(projectId, id, { name: 'Team' });
      expect(await repository.find(projectId, id)).toMatchObject({
        name: 'Team',
        events: ['comment.added'],
      });
    });
  });
}

function describeLimit(name: string, harness: () => WebhookHarness): void {
  describe(`${name} limit`, () => {
    it('is kept when more than there is room for are added at once', async () => {
      const { repository, ...rest } = harness();
      const { projectId, webhook } = await seed({ repository, ...rest }, 'wh-most');
      const other = await seed({ repository, ...rest }, 'wh-most-other');
      await repository.create(other.webhook('a'), 3);

      const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
      const added = await Promise.all(ids.map((id) => repository.create(webhook(id), 3)));

      expect(added.filter(Boolean)).toHaveLength(3);
      expect(await repository.list(projectId)).toHaveLength(3);
      expect(await repository.create(webhook('g'), 4)).toBe(true);
    });
  });
}

function describeDeliveries(name: string, harness: () => WebhookHarness): void {
  describe(`${name} deliveries`, () => {
    it('keeps how the last delivery ended', async () => {
      const { repository, ...rest } = harness();
      const { projectId, webhook } = await seed({ repository, ...rest }, 'wh-note');
      await repository.create(webhook('a'), maxWebhooks);

      await repository.noteDelivery('wh-note-a', 'http_500', at);

      expect(await repository.find(projectId, 'wh-note-a')).toMatchObject({
        lastStatus: 'http_500',
        lastAttemptAt: at,
      });
    });

    it('takes what a webhook was still to be told with it', async () => {
      const { repository, notifications, ...rest } = harness();
      const seeded = await seed({ repository, notifications, ...rest }, 'wh-remove');
      const { projectId, webhook } = seeded;
      await repository.create(webhook('a'), maxWebhooks);
      const event: NotificationEvent = {
        type: 'webhook.test',
        timestamp: at.toISOString(),
        data: { project: { id: projectId, name: 'x', repo: 'example-org/app' }, events: [] },
      };
      const news = { projectId, subject: 's', buildNumber: 1, buildVersion: 0, state: 'x' };
      const rows = ['a', 'b'].map((id) => ({ id: `n-wh-${id}`, channel: `wh-remove-${id}` }));
      await notifications.record({ ...news, event }, rows, at);

      expect(await repository.remove(projectId, 'wh-remove-a')).toBe(true);

      expect(await repository.find(projectId, 'wh-remove-a')).toBeNull();
      const due = await notifications.claimDue({ projectId, at, until: at, limit: 10 });
      expect(due.map(({ channel }) => channel)).toEqual(['wh-remove-b']);
      expect(await repository.remove(projectId, 'wh-remove-a')).toBe(false);
    });

    it('leaves the comments on pull requests, whose channel is no webhook', async () => {
      const { repository, notifications, ...rest } = harness();
      const { projectId } = await seed({ repository, notifications, ...rest }, 'wh-pr');
      await notifications.touchPullRequest({ id: 'n-wh-pr', projectId, subject: 'pr:7' }, at);

      expect(await repository.remove(projectId, pullRequestChannel)).toBe(false);

      const due = await notifications.claimDue({ projectId, at, until: at, limit: 10 });
      expect(due.map(({ subject }) => subject)).toEqual(['pr:7']);
    });

    it('rejects a webhook of a project or user that is not there', async () => {
      const { repository, ...rest } = harness();
      const { webhook } = await seed({ repository, ...rest }, 'wh-orphan');

      for (const orphan of [{ projectId: 'none' }, { createdBy: 'none' }]) {
        await expect(repository.create(webhook('a', orphan), maxWebhooks)).rejects.toSatisfy(
          isForeignKeyViolation,
        );
      }
    });
  });
}

/** Run against every implementation of `WebhookRepository`. */
export function describeWebhookContract(name: string, harness: () => WebhookHarness): void {
  describeStoring(name, harness);
  describeLimit(name, harness);
  describeDeliveries(name, harness);
}
