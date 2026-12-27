import { describe, expect, it } from 'vitest';

import type { ApiBuildRepository, BuildRecord } from '../../../src/ports/build-repository.ts';
import {
  maxCarriedBuilds,
  type CommentRepository,
  type CountedThread,
  type NewComment,
} from '../../../src/ports/comment-repository.ts';
import type { UserRepository } from '../../../src/ports/user-repository.ts';
import type { NewBuild } from '@targus/core';
import { newBuild, sha, snapshotRecord } from '../fixtures.ts';
import { completionOf } from './build-harness.ts';
import { isForeignKeyViolation } from '../d1-semantics.ts';

/** A comments repository, and the repositories of what a comment names. */
export interface CommentHarness {
  readonly repository: CommentRepository;
  readonly builds: ApiBuildRepository;
  readonly users: UserRepository;
  readonly seedProject: (key: string) => Promise<string>;
}

type Harness = () => CommentHarness;

const second = (seconds: number): Date => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds));
let githubId = 9700;

async function seedUser({ users }: CommentHarness, login: string): Promise<string> {
  githubId += 1;
  const avatarUrl = `https://avatars.test/${login}`;
  const id = `user-${login}`;
  return (await users.upsertByGithubId({ id, githubId, login, avatarUrl, now: second(0) })).id;
}

/** A completed build with one snapshot of `story`, whose id is the build's with `-s`. */
async function seedBuild(
  { builds }: CommentHarness,
  projectId: string,
  id: string,
  overrides: Partial<NewBuild> = {},
  storyId = 'story',
): Promise<BuildRecord> {
  const line = { branch: 'feature', prNumber: 7 };
  const build = await builds.create(newBuild(id, projectId, { ...line, ...overrides }));
  const records = [snapshotRecord(`${id}-s`, id, { storyId })];
  await builds.completeWithResults(id, records, completionOf(records));
  return build;
}

/** A comment `id` on the snapshot of `build`. */
function commentOn(build: BuildRecord, id: string, overrides: Partial<NewComment>): NewComment {
  return {
    id,
    projectId: build.projectId,
    buildId: build.id,
    snapshotId: `${build.id}-s`,
    platform: 'ios',
    storyId: 'story',
    variant: 'default',
    parentId: null,
    kind: 'comment',
    body: `body of ${id}`,
    authorId: 'user-missing',
    createdAt: second(1),
    ...overrides,
  };
}

const byComments = (a: CountedThread, b: CountedThread): number => a.comments - b.comments;

const snapshotOf = (build: BuildRecord) => ({
  id: `${build.id}-s`,
  storyId: 'story',
  variant: 'default',
});

function describeThreads(name: string, harness: Harness): void {
  describe(`${name} threads`, () => {
    it('stores a thread and its replies, and reads them oldest first with their authors', async () => {
      const h = harness();
      const build = await seedBuild(h, await h.seedProject('cm-a'), 'cm-a1');
      const ann = await seedUser(h, 'cm-ann');
      const bob = await seedUser(h, 'cm-bob');
      const root = commentOn(build, 'cm-root', { authorId: ann, kind: 'denial', body: '<b>é</b>' });
      await h.repository.create(root);
      const reply = { parentId: 'cm-root', authorId: bob };
      await h.repository.create(commentOn(build, 'cm-r2', { ...reply, createdAt: second(3) }));
      await h.repository.create(commentOn(build, 'cm-r1', { ...reply, createdAt: second(2) }));

      const thread = await h.repository.listThread('cm-root');

      expect(thread.map(({ id }) => id)).toEqual(['cm-root', 'cm-r1', 'cm-r2']);
      expect(thread[0]).toEqual({
        id: 'cm-root',
        projectId: build.projectId,
        buildId: 'cm-a1',
        buildNumber: 1,
        snapshotId: 'cm-a1-s',
        parentId: null,
        kind: 'denial',
        body: '<b>é</b>',
        author: { id: ann, login: 'cm-ann', avatarUrl: 'https://avatars.test/cm-ann' },
        createdAt: second(1).toISOString(),
        editedAt: null,
        resolvedAt: null,
        resolvedBy: null,
      });
      expect(await h.repository.findById('cm-r1')).toEqual(thread[1]);
      expect(await h.repository.findById('cm-none')).toBeNull();
      expect(await h.repository.listThread('cm-none')).toEqual([]);
    });
  });
}

function describeChanges(name: string, harness: Harness): void {
  describe(`${name} changes`, () => {
    it('changes the text of one comment, and resolves and reopens a thread', async () => {
      const h = harness();
      const build = await seedBuild(h, await h.seedProject('cm-b'), 'cm-b1');
      const ann = await seedUser(h, 'cm-cat');
      await h.repository.create(commentOn(build, 'cm-edit', { authorId: ann }));
      await h.repository.create(commentOn(build, 'cm-kept', { authorId: ann }));

      await h.repository.edit('cm-edit', 'better', second(5));
      await h.repository.setResolved('cm-edit', { userId: ann, at: second(6) });

      expect(await h.repository.findById('cm-edit')).toMatchObject({
        body: 'better',
        editedAt: second(5).toISOString(),
        resolvedAt: second(6).toISOString(),
        resolvedBy: 'cm-cat',
      });
      expect(await h.repository.findById('cm-kept')).toMatchObject({
        body: 'body of cm-kept',
        editedAt: null,
        resolvedAt: null,
      });
      await h.repository.setResolved('cm-edit', null);
      expect(await h.repository.findById('cm-edit')).toMatchObject({
        resolvedAt: null,
        resolvedBy: null,
      });
    });

    it('refuses a comment of nobody or on nothing', async () => {
      const h = harness();
      const build = await seedBuild(h, await h.seedProject('cm-c'), 'cm-c1');
      const authorId = await seedUser(h, 'cm-dan');
      const failure = (comment: NewComment) =>
        h.repository.create(comment).then(() => null, isForeignKeyViolation);

      expect(await failure(commentOn(build, 'cm-x', { authorId: 'nobody' }))).toBe(true);
      expect(await failure(commentOn(build, 'cm-y', { authorId, snapshotId: 'none' }))).toBe(true);
    });
  });
}

function describeCarried(name: string, harness: Harness): void {
  describe(`${name} listForSnapshot`, () => {
    it('adds the threads left open on the story in earlier builds of the pull request', async () => {
      const h = harness();
      const projectId = await h.seedProject('cm-d');
      const authorId = await seedUser(h, 'cm-eve');
      const on = async (key: string, overrides: Partial<NewBuild> = {}, storyId = 'story') => {
        const build = await seedBuild(h, projectId, `cm-d-${key}`, overrides, storyId);
        await h.repository.create(commentOn(build, `cm-on-${key}`, { authorId, storyId }));
        return build;
      };
      const first = await on('first');
      await h.repository.create(
        commentOn(first, 'cm-re', { authorId, parentId: 'cm-on-first', createdAt: second(2) }),
      );
      await on('resolved');
      await h.repository.setResolved('cm-on-resolved', { userId: authorId, at: second(9) });
      await on('other-pr', { prNumber: 8 });
      await on('dark', { target: 'dark' });
      await on('web', { platform: 'web' });
      await on('other-story', {}, 'other');
      const current = await on('current', { createdAt: second(20).toISOString() });
      await h.repository.create(commentOn(first, 'cm-variant', { authorId, variant: 'large' }));
      await on('branch', { prNumber: null, trigger: 'pr' });
      await on('later');

      const listed = await h.repository.listForSnapshot(current, snapshotOf(current));

      expect(listed.map(({ id }) => id).sort()).toEqual(['cm-on-current', 'cm-on-first', 'cm-re']);
      // One reply, and a thread on another story, which this build does not have.
      expect((await h.repository.countForBuild(current)).sort(byComments)).toEqual([
        { snapshotId: 'cm-d-current-s', comments: 1, resolved: false },
        { snapshotId: 'cm-d-current-s', comments: 2, resolved: false },
      ]);
    });
  });
}

function describeCarriedToPullRequest(name: string, harness: Harness): void {
  describe(`${name} listForSnapshot`, () => {
    it('carries what was said on a branch over to its pull request', async () => {
      const h = harness();
      const projectId = await h.seedProject('cm-g');
      const authorId = await seedUser(h, 'cm-ivy');
      const carriedTo = async (
        key: string,
        before: Partial<NewBuild>,
        after: Partial<NewBuild>,
      ) => {
        const first = await seedBuild(h, projectId, `cm-g-${key}-1`, { prNumber: null, ...before });
        await h.repository.create(commentOn(first, `cm-g-${key}`, { authorId, kind: 'denial' }));
        const next = await seedBuild(h, projectId, `cm-g-${key}-2`, after);
        const listed = await h.repository.listForSnapshot(next, snapshotOf(next));
        expect(await h.repository.countForBuild(next)).toHaveLength(listed.length);
        return listed.map(({ id }) => id);
      };
      const pr = { trigger: 'pr' } as const;

      expect(await carriedTo('pr', pr, pr)).toEqual(['cm-g-pr']);
      const [from, to] = [
        { ...pr, branch: 'a' },
        { ...pr, branch: 'b' },
      ];
      expect(await carriedTo('branch', from, to)).toEqual([]);
      // A pull request from a fork's `main` is not the default branch.
      const main = { branch: 'main' };
      expect(await carriedTo('main', main, { ...main, ...pr })).toEqual([]);
    });
  });
}

function describeResolvedCarried(name: string, harness: Harness): void {
  describe(`${name} listForSnapshot`, () => {
    it('keeps a carried thread that is resolved after the build was made', async () => {
      const h = harness();
      const projectId = await h.seedProject('cm-f');
      const authorId = await seedUser(h, 'cm-hal');
      const first = await seedBuild(h, projectId, 'cm-f-first');
      await h.repository.create(commentOn(first, 'cm-carried', { authorId }));
      const current = await seedBuild(h, projectId, 'cm-f-now', {
        createdAt: second(20).toISOString(),
      });
      await h.repository.create(commentOn(current, 'cm-own', { authorId }));
      const listedAfter = async (at: Date) => {
        for (const id of ['cm-own', 'cm-carried']) {
          await h.repository.setResolved(id, { userId: authorId, at });
        }
        const listed = await h.repository.listForSnapshot(current, snapshotOf(current));
        const counted = await h.repository.countForBuild(current);
        expect(counted).toEqual(
          listed.map(() => ({ snapshotId: 'cm-f-now-s', comments: 1, resolved: true })),
        );
        return listed.map(({ id }) => id).sort();
      };

      expect(await listedAfter(second(20))).toEqual(['cm-carried', 'cm-own']);
      // A thread of the snapshot itself is listed however long ago it was resolved.
      expect(await listedAfter(second(19))).toEqual(['cm-own']);
    });
  });
}

function describeCarriedLimit(name: string, harness: Harness): void {
  describe(`${name} listForSnapshot`, () => {
    it(`looks back ${String(maxCarriedBuilds)} builds`, async () => {
      const h = harness();
      const projectId = await h.seedProject('cm-e');
      const authorId = await seedUser(h, 'cm-fay');
      const first = await seedBuild(h, projectId, 'cm-e-first');
      await h.repository.create(commentOn(first, 'cm-old', { authorId }));
      const open = (index: number) =>
        h.builds.create(
          newBuild(`cm-e-${String(index)}`, projectId, { branch: 'feature', prNumber: 7 }),
        );
      const listedAt = async (build: BuildRecord) =>
        (await h.repository.listForSnapshot(build, snapshotOf(build))).map(({ id }) => id);
      let last = first;
      for (let index = 1; index <= maxCarriedBuilds; index += 1) last = await open(index);

      expect(await listedAt(last)).toEqual(['cm-old']);
      expect(await listedAt(await open(maxCarriedBuilds + 1))).toEqual([]);
    });
  });
}

/**
 * `ApiBuildRepository.prune` leaves a commented snapshot, for its thread. Not for the in-memory
 * double of the builds, which knows nothing of comments.
 */
export function describeCommentsOfPrunedBuilds(name: string, harness: Harness): void {
  describe(`${name} of a build that is pruned`, () => {
    it('stay, with the snapshot they are on', async () => {
      const h = harness();
      const projectId = await h.seedProject('cm-prune');
      const authorId = await seedUser(h, 'cm-gus');
      // Older than the builds of any other suite, as `prune` looks at every project.
      const createdAt = new Date(Date.UTC(1997, 0, 1)).toISOString();
      const old = await h.builds.create(
        newBuild('cm-pruned', projectId, { branch: 'feature', prNumber: 7, createdAt }),
      );
      const unchanged = { state: 'unchanged', review: 'approved' } as const;
      const records = [
        snapshotRecord('cm-pruned-s', old.id, { ...unchanged, storyId: 'story' }),
        snapshotRecord('cm-pruned-t', old.id, { ...unchanged, storyId: 'other' }),
      ];
      const completion = { ...completionOf(records), status: 'passed' } as const;
      await h.builds.completeWithResults(old.id, records, completion);
      await h.repository.create(commentOn(old, 'cm-prune-note', { authorId }));
      const passed = { branch: 'feature', prNumber: 7, status: 'passed', createdAt } as const;
      await h.builds.create(newBuild('cm-prune-new', projectId, { ...passed, sha: sha('9') }));

      const request = { createdBefore: new Date(Date.UTC(1997, 0, 2)), maxSnapshots: 100 };
      expect(await h.builds.prune(request, second(0))).toEqual([projectId]);

      const left = await h.builds.listSnapshots(old.id);
      expect(left.map(({ id }) => id)).toEqual(['cm-pruned-s']);
      expect(await h.repository.findById('cm-prune-note')).not.toBeNull();
    });
  });
}

/** `CommentRepository`, run against every storage adapter and the in-memory double. */
export function describeCommentContract(name: string, harness: Harness): void {
  describeThreads(name, harness);
  describeChanges(name, harness);
  describeCarried(name, harness);
  describeCarriedToPullRequest(name, harness);
  describeResolvedCarried(name, harness);
  describeCarriedLimit(name, harness);
}
