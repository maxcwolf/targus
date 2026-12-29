import { describe, expect, it } from 'vitest';

import type {
  SnapshotRecord,
  StoryHistoryPage,
  StoryRef,
} from '../../../src/ports/build-repository.ts';
import { newBuild, snapshotRecord } from '../fixtures.ts';
import { completionOf, type BuildHarness } from './build-harness.ts';
import type { NewBuild } from '@targus/core';

const button: StoryRef = { storyId: 'button--primary', variant: 'default', platform: 'ios' };

/** A completed build of `projectId` holding `snapshots` (ids prefixed with the build's). */
async function completedBuild(
  { repository }: BuildHarness,
  projectId: string,
  buildId: string,
  snapshots: readonly Partial<SnapshotRecord>[],
  overrides: Partial<NewBuild> = {},
): Promise<void> {
  await repository.create(newBuild(buildId, projectId, overrides));
  const records = snapshots.map((fields, index) =>
    snapshotRecord(`${buildId}-${String(index)}`, buildId, { storyId: button.storyId, ...fields }),
  );
  await repository.completeWithResults(buildId, records, completionOf(records));
}

type Harness = () => BuildHarness;

function describeOrder(name: string, harness: Harness): void {
  describe(`${name} listStoryHistory order`, () => {
    it('lists the builds where something happened to the story, newest first, with each build', async () => {
      const h = harness();
      const projectId = await h.seedProject('history');
      await completedBuild(h, projectId, 'history-1', [{ state: 'new' }]);
      await completedBuild(h, projectId, 'history-2', [{ state: 'unchanged' }]);
      await completedBuild(h, projectId, 'history-3', [{ state: 'changed' }], {
        branch: 'feature/x',
        prNumber: 7,
      });
      await completedBuild(h, projectId, 'history-4', [{ state: 'removed', imageHash: null }]);
      await completedBuild(h, projectId, 'history-5', [{ state: 'skipped', imageHash: null }]);

      const history = await h.repository.listStoryHistory(projectId, button, { limit: 10 });

      expect(
        history.map(({ build, snapshot }) => [build.number, build.branch, snapshot.state]),
      ).toEqual([
        [4, 'main', 'removed'],
        [3, 'feature/x', 'changed'],
        [1, 'main', 'new'],
      ]);
      expect(history[1]?.snapshot).toMatchObject({ id: 'history-3-0', buildId: 'history-3' });
      expect(history[1]?.build).toMatchObject({ id: 'history-3', prNumber: 7, projectId });
    });
  });
}

function describeScope(name: string, harness: Harness): void {
  describe(`${name} listStoryHistory scope`, () => {
    it('keeps to the story, its variant, its platform, the target asked for and the project', async () => {
      const h = harness();
      const projectId = await h.seedProject('history-scope');
      const otherProject = await h.seedProject('history-other');
      await completedBuild(h, projectId, 'scope-1', [
        { state: 'new' },
        { state: 'new', variant: 'ax5' },
        { state: 'new', storyId: 'card--default' },
      ]);
      await completedBuild(h, projectId, 'scope-web', [{ state: 'new' }], { platform: 'web' });
      await completedBuild(h, projectId, 'scope-ipad', [{ state: 'new' }], { target: 'ipad' });
      await completedBuild(h, otherProject, 'scope-other', [{ state: 'new' }]);

      const ids = async (
        story: StoryRef,
        project = projectId,
        target?: string,
      ): Promise<string[]> =>
        (await h.repository.listStoryHistory(project, story, { limit: 10, target })).map(
          (entry) => entry.snapshot.id,
        );

      expect(await ids(button, projectId, '')).toEqual(['scope-1-0']);
      expect(await ids(button, projectId, 'ipad')).toEqual(['scope-ipad-0']);
      expect(await ids(button)).toEqual(['scope-ipad-0', 'scope-1-0']);
      expect(await ids({ ...button, variant: 'ax5' })).toEqual(['scope-1-1']);
      expect(await ids({ ...button, platform: 'web' })).toEqual(['scope-web-0']);
      expect(await ids({ ...button, platform: 'android' })).toEqual([]);
      expect(await ids(button, otherProject)).toEqual(['scope-other-0']);
      expect(await ids({ ...button, storyId: 'never-captured' })).toEqual([]);
    });

    it('returns at most the limit, the newest, or those before a build', async () => {
      const h = harness();
      const projectId = await h.seedProject('history-limit');
      for (const key of ['a', 'b', 'c']) {
        await completedBuild(h, projectId, `limit-${key}`, [{ state: 'changed' }]);
      }

      const numbers = async (page: StoryHistoryPage): Promise<number[]> =>
        (await h.repository.listStoryHistory(projectId, button, page)).map(
          ({ build }) => build.number,
        );

      expect(await numbers({ limit: 2 })).toEqual([3, 2]);
      expect(await numbers({ limit: 2, before: 2 })).toEqual([1]);
    });
  });
}

function describeRecent(name: string, harness: Harness): void {
  describe(`${name} listRecentCaptures`, () => {
    it('reads the story, in any state, in the last builds of its platform', async () => {
      const h = harness();
      const projectId = await h.seedProject('recent');
      const otherProject = await h.seedProject('recent-other');
      await completedBuild(h, projectId, 'recent-1', [{ state: 'new' }]);
      await completedBuild(h, projectId, 'recent-2', [
        { state: 'unchanged' },
        { state: 'unstable', variant: 'ax5' },
        { state: 'changed', storyId: 'card--default' },
      ]);
      await completedBuild(h, projectId, 'recent-3', [], { branch: 'dev' });
      await completedBuild(h, projectId, 'recent-4', [{ state: 'skipped' }], { prNumber: 7 });
      await completedBuild(h, projectId, 'recent-web', [{ state: 'changed' }], { platform: 'web' });
      await completedBuild(h, otherProject, 'recent-other', [{ state: 'changed' }]);

      const { variant, ...story } = button;
      const states = async (builds: number, variants = [variant]) =>
        (await h.repository.listRecentCaptures(projectId, { ...story, variants }, builds)).map(
          ({ build, snapshot }) => [build.number, build.prNumber, snapshot.state],
        );

      expect(await states(10)).toEqual([
        [4, 7, 'skipped'],
        [2, null, 'unchanged'],
        [1, null, 'new'],
      ]);
      expect(await states(3)).toEqual([
        [4, 7, 'skipped'],
        [2, null, 'unchanged'],
      ]);
      expect(await states(10, ['ax5', 'none'])).toEqual([[2, null, 'unstable']]);
    });
  });
}

/**
 * `listStoryHistory` and `listRecentCaptures`, run against every storage adapter and the in-memory
 * double so the double cannot drift from what the databases do.
 */
export function describeBuildHistory(name: string, harness: Harness): void {
  describeOrder(name, harness);
  describeScope(name, harness);
  describeRecent(name, harness);
}
