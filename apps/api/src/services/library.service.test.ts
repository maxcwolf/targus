import { GetLibraryResponse, type Platform } from '@targus/core';
import { describe, expect, it } from 'vitest';

import {
  imageHash,
  newBuild,
  newProject,
  sha,
  snapshotRecord,
} from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { getLibrary } from './library.service.ts';

async function setup() {
  const deps = createTestDeps({ github: createRecordingGitHub(['octocat']) });
  const project = await deps.projects.create(newProject('lib', { installationId: 42 }));
  const member = await signInReviewer(deps, 'octocat');
  const outsider = await signInReviewer(deps, 'outsider');
  return { deps, project, member, outsider };
}

describe('getLibrary', () => {
  it('is empty until the default branch has a baseline', async () => {
    const { deps, project, member } = await setup();
    await deps.builds.create(newBuild('pending', project.id, { status: 'pending' }));
    await deps.builds.create(
      newBuild('pr', project.id, { status: 'accepted', branch: 'feature/x', prNumber: 3 }),
    );
    // A pull request from a fork's `main` is not the default branch.
    await deps.builds.create(newBuild('fork', project.id, { status: 'accepted', prNumber: 4 }));

    expect(await getLibrary(deps, member, project.id)).toEqual({
      platform: null,
      platforms: [],
      target: '',
      targets: [],
      build: null,
      stories: [],
    });
  });
});

/** The snapshots of a build that changed two stories, one of them approved, and lost a third. */
const latestStories = [
  snapshotRecord('l1', 'latest', {
    storyId: 'button--primary',
    title: 'Button',
    name: 'Primary',
    state: 'changed',
    review: 'approved',
    imageHash: imageHash('2'),
    baselineHash: imageHash('1'),
  }),
  snapshotRecord('l2', 'latest', {
    storyId: 'gone',
    state: 'removed',
    review: 'approved',
    imageHash: null,
    baselineHash: imageHash('3'),
  }),
  snapshotRecord('l3', 'latest', {
    storyId: 'card--plain',
    title: 'Card',
    name: 'Plain',
    state: 'changed',
    review: 'pending',
    imageHash: imageHash('5'),
    baselineHash: imageHash('4'),
  }),
];

describe('getLibrary stories', () => {
  it('lists the accepted stories of the latest baseline on the default branch', async () => {
    const { deps, project, member } = await setup();
    await deps.builds.create(newBuild('old', project.id, { status: 'passed' }));
    // One story waits for a review, and shows the image it had.
    const latest = { sha: sha('b'), baselineBuildId: 'old', status: 'pending' } as const;
    await deps.builds.create(newBuild('latest', project.id, latest));
    await deps.builds.create(newBuild('again', project.id, { status: 'passed' }));
    // Seeded directly: these builds were created already completed.
    deps.builds.snapshots.set('old', [snapshotRecord('o1', 'old')]);
    deps.builds.snapshots.set('latest', latestStories);

    const response = await getLibrary(deps, member, project.id);

    expect(GetLibraryResponse.parse(response)).toEqual(response);
    expect([response.platform, response.platforms]).toEqual(['ios', ['ios']]);
    expect(response.build).toMatchObject({ id: 'latest', number: 2, status: 'pending' });
    expect(response.build).not.toHaveProperty('tally');
    expect(response.stories).toEqual([
      {
        storyId: 'button--primary',
        variant: 'default',
        title: 'Button',
        name: 'Primary',
        imageHash: imageHash('2'),
      },
      {
        storyId: 'card--plain',
        variant: 'default',
        title: 'Card',
        name: 'Plain',
        imageHash: imageHash('4'),
      },
    ]);
  });
});

describe('getLibrary platforms and targets', () => {
  it('reads one platform: the one asked for, else the first in ios, android, web order', async () => {
    const { deps, project, member } = await setup();
    const signedOff = (id: string, platform: Platform) =>
      deps.builds.create(newBuild(id, project.id, { status: 'passed', platform }));
    await signedOff('web-1', 'web');
    await signedOff('android-1', 'android');
    await deps.builds.create(newBuild('ios-pending', project.id, { status: 'pending' }));
    const read = (platform?: Platform) =>
      getLibrary(deps, member, project.id, platform === undefined ? {} : { platform });

    expect(await read()).toMatchObject({
      platform: 'android',
      platforms: ['android', 'web'],
      build: { id: 'android-1', platform: 'android' },
    });
    expect(await read('web')).toMatchObject({ platform: 'web', build: { id: 'web-1' } });
    expect(await read('ios')).toEqual({
      platform: 'ios',
      platforms: ['android', 'web'],
      target: '',
      targets: [],
      build: null,
      stories: [],
    });
  });

  it('reads one target: the one asked for, else the one without a name, else the first', async () => {
    const { deps, project, member } = await setup();
    const create = (id: string, overrides: { platform: Platform; target: string }) =>
      deps.builds.create(newBuild(id, project.id, { status: 'passed', ...overrides }));
    await create('ios-dark', { platform: 'ios', target: 'dark' });
    await create('ios', { platform: 'ios', target: '' });
    await create('web-wide', { platform: 'web', target: 'wide' });
    await create('web-dark', { platform: 'web', target: 'dark' });

    expect(await getLibrary(deps, member, project.id)).toMatchObject({
      platforms: ['ios', 'web'],
      target: '',
      targets: ['', 'dark'],
      build: { id: 'ios' },
    });
    expect(await getLibrary(deps, member, project.id, { target: 'dark' })).toMatchObject({
      target: 'dark',
      build: { id: 'ios-dark' },
    });
    expect(await getLibrary(deps, member, project.id, { platform: 'web' })).toMatchObject({
      target: 'dark',
      targets: ['dark', 'wide'],
      build: { id: 'web-dark' },
    });
  });
});

describe('getLibrary access', () => {
  it('answers not_found for an unknown project and forbidden outside the org', async () => {
    const { deps, project, member, outsider } = await setup();

    await expect(getLibrary(deps, member, 'nope')).rejects.toMatchObject({ code: 'not_found' });
    await expect(getLibrary(deps, outsider, project.id)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
