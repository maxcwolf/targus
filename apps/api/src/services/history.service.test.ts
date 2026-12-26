import { GetStoryHistoryQuery, GetStoryHistoryResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { imageHash, newBuild, newProject, snapshotRecord } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import type { SnapshotRecord } from '../ports/build-repository.ts';
import { getStoryHistory } from './history.service.ts';

const query = (fields: Record<string, string> = {}): GetStoryHistoryQuery =>
  GetStoryHistoryQuery.parse({ storyId: 'button--primary', platform: 'ios', ...fields });

async function setup() {
  const deps = createTestDeps({ github: createRecordingGitHub(['octocat']) });
  const project = await deps.projects.create(newProject('hist', { installationId: 42 }));
  const member = await signInReviewer(deps, 'octocat');
  const outsider = await signInReviewer(deps, 'outsider');
  for (const [id, state] of [
    ['first', 'new'],
    ['second', 'unchanged'],
    ['third', 'changed'],
  ] as const) {
    await deps.builds.create(newBuild(id, project.id, { status: 'accepted' }));
    // Seeded directly: these builds were created already signed off.
    deps.builds.snapshots.set(id, [
      snapshotRecord(`${id}-s`, id, { storyId: 'button--primary', state, review: 'approved' }),
    ]);
  }
  return { deps, project, member, outsider };
}

describe('getStoryHistory', () => {
  it('returns the story’s changes newest first, in wire form', async () => {
    const { deps, project, member } = await setup();

    const response = await getStoryHistory(deps, member, project.id, query());

    expect(GetStoryHistoryResponse.parse(response)).toEqual(response);
    expect(response.entries.map((entry) => [entry.build.number, entry.snapshot.state])).toEqual([
      [3, 'changed'],
      [1, 'new'],
    ]);
    expect(response.entries[0]?.build).not.toHaveProperty('tally');
    expect(response.entries[0]?.build).not.toHaveProperty('storiesHash');
  });

  it('honours the limit, and is empty for a story never captured', async () => {
    const { deps, project, member } = await setup();

    const one = await getStoryHistory(deps, member, project.id, query({ limit: '1' }));
    const none = await getStoryHistory(deps, member, project.id, query({ storyId: 'nope' }));

    expect(one.entries.map((entry) => entry.build.number)).toEqual([3]);
    expect(none).toEqual({ entries: [], nextCursor: null });
  });

  it('is not found for an unknown project and forbidden to a non-member', async () => {
    const { deps, project, member, outsider } = await setup();

    await expect(getStoryHistory(deps, member, 'nope', query())).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(getStoryHistory(deps, outsider, project.id, query())).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});

describe('the history of a story pushed again and again', () => {
  it('makes one entry of builds of a line that say the same, whatever comes in between', async () => {
    const { deps, project, member } = await setup();
    const add = async (id: string, prNumber: number, snapshot: Partial<SnapshotRecord>) => {
      const line = { branch: `pr-${String(prNumber)}`, prNumber, status: 'pending' } as const;
      await deps.builds.create(newBuild(id, project.id, line));
      deps.builds.snapshots.set(id, [
        snapshotRecord(id, id, { storyId: 'button--primary', ...snapshot }),
      ]);
    };
    const change = { state: 'changed', imageHash: imageHash('2') } as const;
    await add('p7-1', 7, change);
    await add('p8-1', 8, change);
    await add('p7-2', 7, change);
    await add('p7-3', 7, { ...change, review: 'approved' });
    await add('p8-2', 8, { state: 'unstable', imageHash: imageHash('3') });
    await add('p7-4', 7, { ...change, review: 'approved' });
    await add('p8-3', 8, { state: 'unstable', imageHash: imageHash('4') });
    const shown = async (fields: Record<string, string>) => {
      const page = await getStoryHistory(deps, member, project.id, query(fields));
      return {
        entries: page.entries.map(({ snapshot, repeatedIn }) => [snapshot.id, ...repeatedIn]),
        nextCursor: page.nextCursor,
      };
    };

    const all = await shown({});
    expect(all).toEqual({
      entries: [
        ['p8-3', 'p8-2'],
        ['p7-4', 'p7-3'],
        ['p7-2', 'p7-1'],
        ['p8-1'],
        ['third-s'],
        ['first-s'],
      ],
      nextCursor: null,
    });

    // A page ends before the entry that does not fit, so that nothing is left out or told twice.
    const first = await shown({ limit: '3' });
    expect(first.entries).toEqual([['p8-3', 'p8-2'], ['p7-4', 'p7-3'], ['p7-2']]);
    const second = await shown({ limit: '3', cursor: first.nextCursor ?? '' });
    expect(second.entries).toEqual([['p8-1'], ['p7-1'], ['third-s']]);
    const third = await shown({ limit: '3', cursor: second.nextCursor ?? '' });
    expect(third).toEqual({ entries: [['first-s']], nextCursor: null });
  });
});
