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
  return { deps, project, member };
}

const changed = {
  state: 'changed',
  imageHash: imageHash('2'),
  baselineHash: imageHash('1'),
} as const;

describe('getLibrary of what is accepted as of one build', () => {
  it('shows what the accepted library showed when that build was its latest', async () => {
    const { deps, project, member } = await setup();
    const latest = { sha: sha('b'), baselineBuildId: 'old', status: 'pending' } as const;
    await deps.builds.create(newBuild('latest', project.id, latest));
    deps.builds.snapshots.set('latest', [
      snapshotRecord('l1', 'latest', { ...changed, storyId: 'approved', review: 'approved' }),
      snapshotRecord('l2', 'latest', { ...changed, storyId: 'open', review: 'pending' }),
    ]);
    const { stories } = await getLibrary(deps, member, project.id);
    await deps.builds.create(newBuild('newer', project.id, { status: 'passed', sha: sha('c') }));

    const query = { build: 'latest', basis: 'accepted' } as const;
    const linked = await getLibrary(deps, member, project.id, query);

    expect(linked).toMatchObject({ basis: 'accepted', build: { id: 'latest' }, stories });
    expect(stories.map(({ imageHash }) => imageHash)).toEqual([imageHash('2'), imageHash('1')]);
    const captured = await getLibrary(deps, member, project.id, { build: 'latest' });
    expect(captured.stories.map(({ imageHash }) => imageHash)).toEqual([
      imageHash('2'),
      imageHash('2'),
    ]);
  });
});

describe('getLibrary builds to pick from', () => {
  it('are those with results of the branch, platform and target on screen', async () => {
    const { deps, project, member } = await setup();
    const create = (id: string, overrides: Parameters<typeof newBuild>[2]) =>
      deps.builds.create(newBuild(id, project.id, { status: 'passed', ...overrides }));
    await create('main-1', {});
    // Neither the other target's builds nor a fork's take the places of the branch's own.
    for (let i = 0; i < 20; i += 1) await create(`ipad-${String(i)}`, { target: 'ipad' });
    for (let i = 0; i < 20; i += 1) await create(`fork-${String(i)}`, { prNumber: 4 });
    await create('running', { status: 'in_progress' });
    await create('dev-1', { branch: 'dev', prNumber: 5 });
    await create('dev-2', { branch: 'dev', prNumber: 5, status: 'failed' });
    const pick = async (query: Parameters<typeof getLibrary>[3]) =>
      (await getLibrary(deps, member, project.id, query)).builds.map(({ id }) => id);

    expect(await pick({})).toEqual(['main-1']);
    expect(await pick({ target: 'ipad' })).toHaveLength(20);
    expect(await pick({ branch: 'dev' })).toEqual(['dev-2', 'dev-1']);
    expect(await pick({ build: 'dev-1' })).toEqual(['dev-2', 'dev-1']);
    expect(await pick({ build: 'fork-0' })).toEqual(['main-1']);
  });
});
