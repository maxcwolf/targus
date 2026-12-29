import type { NewBuild } from '@targus/core';
import { describe, expect, it } from 'vitest';

import type { BuildRecord, SnapshotRecord } from '../../../src/ports/build-repository.ts';
import { newBuild, sha, snapshotRecord } from '../fixtures.ts';
import { completionOf, records, type BuildHarness } from './build-harness.ts';

// What came after a build, and whose check GitHub is yet to be told of (ADR 0059).

type Harness = () => BuildHarness;

const pr = { branch: 'feature', prNumber: 7 } as const;

/** Opens builds of one project with ids `<key>-1` upward, completed unless `open`. */
function builder({ repository }: BuildHarness, projectId: string, key: string) {
  let count = 0;
  return async (
    overrides: Partial<NewBuild> = {},
    snapshots: readonly Partial<SnapshotRecord>[] | 'open' = [],
  ): Promise<BuildRecord> => {
    count += 1;
    const id = `${key}-${String(count)}`;
    const build = await repository.create(newBuild(id, projectId, { ...pr, ...overrides }));
    if (snapshots === 'open') return build;
    const stored = snapshots.map((fields, index) =>
      snapshotRecord(`${id}-${String(index)}`, id, fields),
    );
    await repository.completeWithResults(id, stored, completionOf(stored));
    return (await repository.findAnyById(id)) ?? build;
  };
}

function describeNewer(name: string, harness: Harness): void {
  describe(`${name} findNewerOnLine`, () => {
    it('finds the newest completed build of the line, platform and target', async () => {
      const h = harness();
      const build = builder(h, await h.seedProject('nl-a'), 'nl-a');
      const first = await build({ sha: sha('1') });
      await build({ sha: sha('2') });
      const third = await build({ sha: sha('3') });
      await build({ sha: sha('4') }, 'open');
      await build(
        { sha: sha('5'), abandonedAt: '2026-01-01T00:00:00.000Z', status: 'failed' },
        'open',
      );
      await build({ sha: sha('6'), prNumber: 8 });
      await build({ sha: sha('6'), prNumber: null });
      await build({ sha: sha('6'), branch: 'other' });
      await build({ sha: sha('6'), platform: 'web' });
      await build({ sha: sha('6'), target: 'dark' });

      expect(await h.repository.findNewerOnLine(first)).toMatchObject({ id: third.id, number: 3 });
      expect(await h.repository.findNewerOnLine(third)).toBeNull();
    });

    it('is not outdated by an old commit built again, or by another device', async () => {
      const h = harness();
      const build = builder(h, await h.seedProject('nl-b'), 'nl-b');
      const old = await build({ sha: sha('1') });
      const phone = await build({ sha: sha('2') });
      const again = await build({ sha: sha('1') });
      await build({ sha: sha('2'), device: 'iPad mini' });
      await build({ sha: sha('2'), appearance: null });

      expect(await h.repository.findNewerOnLine(phone)).toBeNull();
      const rerun = await build({ sha: sha('2') });
      expect((await h.repository.findNewerOnLine(phone))?.id).toBe(rerun.id);
      // The commit of build 2 came after both builds of the old one.
      expect((await h.repository.findNewerOnLine(old))?.id).toBe(rerun.id);
      expect(await h.repository.findNewerOnLine(again)).toBeNull();
    });
  });
}

function describeFirstPullRequest(name: string, harness: Harness): void {
  describe(`${name} findNewerOnLine of a branch that gets its pull request`, () => {
    it('goes on from the builds of the branch to those of the pull request', async () => {
      const h = harness();
      const build = builder(h, await h.seedProject('nl-c'), 'nl-c');
      const branch = { prNumber: null, trigger: 'pr' } as const;
      const first = await build({ sha: sha('1'), ...branch });
      const second = await build({ sha: sha('2'), ...branch });
      const opened = await build({ sha: sha('2'), trigger: 'pr' });

      expect((await h.repository.findNewerOnLine(first))?.id).toBe(opened.id);
      expect((await h.repository.findNewerOnLine(second))?.id).toBe(opened.id);
      // An old commit of the branch, built again for the pull request.
      await build({ sha: sha('1'), trigger: 'pr' });
      expect(await h.repository.findNewerOnLine(opened)).toBeNull();
    });

    it("does not go on from the default branch to a pull request from a fork's main", async () => {
      const h = harness();
      const build = builder(h, await h.seedProject('nl-d'), 'nl-d');
      const main = await build({ sha: sha('1'), branch: 'main', prNumber: null });
      await build({ sha: sha('2'), branch: 'main', trigger: 'pr' });

      expect(await h.repository.findNewerOnLine(main)).toBeNull();
      const next = await build({ sha: sha('3'), branch: 'main', prNumber: null });
      expect((await h.repository.findNewerOnLine(main))?.id).toBe(next.id);
    });
  });
}

function describeLater(name: string, harness: Harness): void {
  describe(`${name} listLaterSnapshots`, () => {
    it('lists the stories in later builds of the project by their review', async () => {
      const h = harness();
      const projectId = await h.seedProject('ls-a');
      const build = builder(h, projectId, 'ls-a');
      const other = builder(h, await h.seedProject('ls-b'), 'ls-b');
      const a = { storyId: 'a' };
      await build({}, [a]);
      await build({}, [a, { storyId: 'b' }, { storyId: 'c' }, { ...a, variant: 'dark' }]);
      await build({}, [
        { ...a, review: 'approved' },
        { storyId: 'b', state: 'unchanged' },
      ]);
      await build({ branch: 'main', prNumber: null, platform: 'web' }, [a]);
      await other({}, [a]);
      await other({}, [a]);

      const ids = async (after: number, review: 'pending' | 'approved', limit = 10) =>
        (await h.repository.listLaterSnapshots(projectId, after, ['a', 'b'], review, limit)).map(
          ({ build: { number }, snapshot }) => `${String(number)} ${snapshot.id}`,
        );

      const pending = await ids(1, 'pending');
      expect(pending[0]).toBe('4 ls-a-4-0');
      expect(pending.slice(1).sort()).toEqual(['2 ls-a-2-0', '2 ls-a-2-1', '2 ls-a-2-3']);
      expect(await ids(1, 'approved')).toEqual(['3 ls-a-3-0']);
      expect(await ids(4, 'pending')).toEqual([]);
      expect(await ids(1, 'pending', 1)).toEqual(['4 ls-a-4-0']);
      expect(await h.repository.listLaterSnapshots(projectId, 1, [], 'pending', 10)).toEqual([]);
    });
  });
}

const day = (number: number): Date => new Date(Date.UTC(2026, 1, number));

function describeDue(name: string, harness: Harness): void {
  describe(`${name} due checks`, () => {
    it('is due from a write of the build until the state read then is shown', async () => {
      const h = harness();
      const { repository } = h;
      const projectId = await h.seedProject('due-a');
      await repository.create(newBuild('due-a', projectId));
      const dueAt = async () => (await repository.findAnyById('due-a'))?.checkDueAt ?? null;
      const stored = records('due-a', 'due-a', 1);
      const completion = { ...completionOf(stored), checkDueAt: day(1) };

      await repository.completeWithResults('due-a', stored, completion);
      expect(await dueAt()).toBe(day(1).toISOString());

      const { version } = await repository.readForReview('due-a');
      const decision = { review: 'approved', reviewedBy: 'octocat', reviewedAt: day(2) } as const;
      const { status, tally } = completion;
      const commit = { ...decision, snapshotIds: ['due-a-000'], status, tally, checkDueAt: day(2) };
      const approvals = { record: [], withdraw: [] };
      await repository.commitReview('due-a', version, { ...commit, approvals });
      // Whoever showed the first state does not know of the second.
      await repository.clearCheckDue('due-a', day(1).toISOString());
      expect(await dueAt()).toBe(day(2).toISOString());

      await repository.clearCheckDue('due-a', day(2).toISOString());
      expect(await dueAt()).toBeNull();
      await repository.setCheckDue(['due-a'], day(3));
      expect(await dueAt()).toBe(day(3).toISOString());
    });

    it('lists the longest due first, but none of an old build', async () => {
      const h = harness();
      const { repository } = h;
      const projectId = await h.seedProject('due-b');
      const open = async (id: string, createdAt: Date, dueAt: Date | null) => {
        await repository.create(newBuild(id, projectId, { createdAt: createdAt.toISOString() }));
        if (dueAt !== null) await repository.setCheckDue([id], dueAt);
      };
      await open('due-new', day(10), day(12));
      await open('due-old', day(10), day(11));
      await open('due-just-now', day(10), day(20));
      await open('due-not', day(10), null);
      await open('due-ancient', day(1), day(2));

      const ids = async (limit: number) =>
        (await repository.listDueChecks(day(15), day(5), limit)).map(({ id }) => id);

      expect(await ids(10)).toEqual(['due-old', 'due-new']);
      expect(await ids(1)).toEqual(['due-old']);
    });
  });
}

/** What the builds port says of later builds and due checks, for every implementation. */
export function describeLaterBuilds(name: string, harness: Harness): void {
  describeNewer(name, harness);
  describeFirstPullRequest(name, harness);
  describeLater(name, harness);
  describeDue(name, harness);
}
