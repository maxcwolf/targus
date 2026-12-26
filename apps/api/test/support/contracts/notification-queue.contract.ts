import { maxWebhooks } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { isForeignKeyViolation } from '../d1-semantics.ts';
import { eventOf, lane, second, type Harness } from './notification-lane.ts';

/** Rows of other projects and channels, and the ends of the queue. */
function describeQueue(name: string, harness: Harness): void {
  describe(`${name} queue`, () => {
    it('hands out what has been due the longest, of one project or of all', async () => {
      const { repository, seedProject } = harness();
      const [a, b] = [await seedProject('nt-all-a'), await seedProject('nt-all-b')];
      const touch = (id: string, projectId: string, at: number) =>
        repository.touchPullRequest({ id, projectId, subject: `pr:${id}` }, second(at));
      await touch('nt-late-b', b, -20);
      await touch('nt-first-a', a, -30);
      await touch('nt-later-a', a, 5);
      const claim = (options: { projectId?: string; limit: number }) =>
        repository.claimDue({ at: second(0), until: second(60), ...options });

      const [first] = await claim({ limit: 1, projectId: a });
      const rest = await claim({ limit: 10 });

      expect(first).toMatchObject({ id: 'nt-first-a', projectId: a, subject: 'pr:nt-first-a' });
      const mine = rest.filter(({ projectId }) => [a, b].includes(projectId));
      expect(mine.map(({ id }) => id)).toEqual(['nt-late-b']);
    });

    it('remembers the comment on a pull request while it is written again', async () => {
      const { repository, seedProject } = harness();
      const projectId = await seedProject('nt-comment');
      const row = { id: 'nt-pr', projectId, subject: 'pr:41' };
      const claim = async () =>
        (await repository.claimDue({ projectId, at: second(0), until: second(60), limit: 10 }))[0];
      await repository.touchPullRequest(row, second(0));
      expect(await claim()).toMatchObject({ rev: 1, state: '', remoteId: null, event: null });

      await repository.touchPullRequest({ ...row, id: 'nt-pr-2' }, second(0));
      const comment = { state: 'digest', remoteId: 5_000_000_000 };
      await repository.finish({ id: 'nt-pr', rev: 1, retryAt: null, comment });

      expect(await claim()).toMatchObject({ id: 'nt-pr', rev: 2, attempts: 1, ...comment });
    });
  });
}

function describeRows(name: string, harness: Harness): void {
  describe(`${name} rows`, () => {
    it('forgets what has not changed for long', async () => {
      const { repository } = harness();
      const told = await lane(harness(), 'nt-prune');
      const other = await lane(harness(), 'nt-prune-new');
      await told.record(1, 'needs_review:a');
      other.wait(100);
      await other.record(1, 'needs_review:a');
      await repository.prune(second(50));

      other.wait(100);
      expect(await other.claim()).toHaveLength(1);
      expect(await told.claim()).toEqual([]);
    });

    it('tells several webhooks of one change, and rejects a project that is not there', async () => {
      const { repository, seedProject } = harness();
      const projectId = await seedProject('nt-several');
      const channels = Array.from({ length: maxWebhooks }, (_, n) => ({
        id: `nt-several-${String(n)}`,
        channel: `w-several-${String(n)}`,
      }));
      const news = {
        projectId,
        subject: 's',
        buildNumber: 1,
        buildVersion: 0,
        state: 'approved',
        event: eventOf('x'),
      };
      await repository.record(news, channels, second(0));

      const at = { at: second(0), until: second(60), limit: 10 };
      expect(await repository.claimDue({ projectId, ...at })).toHaveLength(maxWebhooks);
      const row = { id: 'nt-orphan', channel: 'w' };
      const orphan = repository.record({ ...news, projectId: 'none' }, [row], second(0));
      await expect(orphan).rejects.toSatisfy(isForeignKeyViolation);
    });
  });
}

/** The part of the contract about many rows: whose turn it is, and what is forgotten. */
export function describeNotificationQueue(name: string, harness: Harness): void {
  describeQueue(name, harness);
  describeRows(name, harness);
}
