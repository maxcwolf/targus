import type { NewBuild } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newBuild, newProject, sha, tallyOf } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createCheckRun, reportCheck, syncCheckRun } from './check-run.ts';

// A commit's check is a commit status, shared by every build of that commit, platform and target
// (ADR 0040). It says what the newest build of each device adds up to (ADR 0046, ADR 0056).

const approved = tallyOf({ changed: 1 });
const threePending = tallyOf({ changed: 3 }, { pendingCount: 3 });
const compared = { status: 'pending', baselineBuildId: 'b0' } as const;

/** A project with one reviewed build, on an iPhone 17. */
async function setup(github = createRecordingGitHub()) {
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('newest', { installationId: 42 }));
  const create = (id: string, overrides: Partial<NewBuild> = {}, tally = threePending) =>
    deps.builds.create(newBuild(id, project.id, { ...compared, ...overrides }), tally);
  const older = await create('older', { status: 'accepted' }, approved);
  return { deps, github, project, older, create };
}

describe('the check of a commit that was built again', () => {
  it('is left to the newer build when an older build is reviewed', async () => {
    const { deps, github, project, older, create } = await setup();
    await create('newer');

    await syncCheckRun(deps, project, { ...older, checkRunId: 901 });
    await syncCheckRun(deps, project, older);

    expect(github.updates).toEqual([]);
    expect(github.creates).toEqual([]);
    expect(deps.log.warnings).toEqual([]);
  });

  it('is not created by results that arrive for the older build, and the claim is released', async () => {
    const { deps, github, project, older, create } = await setup();
    await create('newer');

    expect(await createCheckRun(deps, project, older)).toEqual({ missing: 'pending' });
    expect(await createCheckRun(deps, project, older)).toEqual({ missing: 'pending' });

    expect(github.creates).toEqual([]);
    expect(deps.builds.builds[0]?.checkRunId).toBeNull();
  });
});

describe('the check of a commit while a build of it is capturing', () => {
  it('waits for the newer build, whichever of the two sends it', async () => {
    const { deps, github, project, older, create } = await setup();
    const newer = await create('newer', { status: 'in_progress' }, tallyOf({}));

    await reportCheck(deps, project, newer);
    await syncCheckRun(deps, project, { ...older, checkRunId: 901 });

    const capturing = {
      state: { status: 'in_progress', summary: 'Capturing' },
      detailsUrl: 'https://targus.test/builds/newer',
    };
    expect(github.updates).toMatchObject([capturing, capturing]);
  });

  it('waits for a second device that is capturing, and fails when its run dies', async () => {
    const { deps, github, project, older, create } = await setup();
    await create('ipad', { status: 'in_progress', device: 'iPad' }, tallyOf({}));

    await syncCheckRun(deps, project, { ...older, checkRunId: 901 });
    deps.clock.advance(2 * 3_600_000 + 1);
    await syncCheckRun(deps, project, { ...older, checkRunId: 901 });

    expect(github.updates.map(({ state, detailsUrl }) => [state.summary, detailsUrl])).toEqual([
      ['Capturing', 'https://targus.test/builds/ipad'],
      ['The run did not finish', 'https://targus.test/builds/ipad'],
    ]);
  });

  it('is set whatever builds of another platform, target or commit say', async () => {
    const { deps, github, project, older, create } = await setup();
    await create('web', { platform: 'web' });
    await create('dark', { target: 'dark' });
    await create('next', { sha: sha('9') });

    await syncCheckRun(deps, project, { ...older, checkRunId: 901 });

    expect(github.updates.map((update) => update.state.summary)).toEqual([
      'All visual changes approved',
    ]);
  });
});

describe('the check of a commit that was built on another device since', () => {
  it('says what both add up to, and opens the one that needs a review', async () => {
    const { deps, github, project, older, create } = await setup();
    const other = await create('other', { device: 'iPhone 16e' });

    await createCheckRun(deps, project, other);
    await syncCheckRun(deps, project, { ...older, checkRunId: 901 });

    const said = [...github.creates, ...github.updates];
    expect(said.map(({ state, detailsUrl }) => [state.summary, detailsUrl])).toEqual([
      ['3 changes awaiting review', 'https://targus.test/builds/other'],
      ['3 changes awaiting review', 'https://targus.test/builds/other'],
    ]);
  });

  it('is not green while the older device still waits for a review', async () => {
    const { deps, github, project, create } = await setup();
    await create('waiting', {});
    const other = await create('other', { device: 'iPhone 16e', status: 'accepted' }, approved);

    await createCheckRun(deps, project, other);

    expect(github.creates.map(({ state, detailsUrl }) => [state.status, detailsUrl])).toEqual([
      ['in_progress', 'https://targus.test/builds/waiting'],
    ]);
  });
});

describe('the check of a commit captured in light and dark by a CLI without targets', () => {
  it('is not green while the light capture waits for a review', async () => {
    const { deps, github, project, create } = await setup();
    await create('light', { appearance: 'light' });
    const dark = await create('dark', { appearance: 'dark', status: 'accepted' }, approved);

    await createCheckRun(deps, project, dark);

    expect(github.creates.map(({ state, detailsUrl }) => [state.status, detailsUrl])).toEqual([
      ['in_progress', 'https://targus.test/builds/light'],
    ]);
  });
});

describe('a newer build that gets its results while an older build sets the check', () => {
  it('has its own state sent again, so the check ends on the newer build', async () => {
    const recording = createRecordingGitHub();
    const { deps, project, older, create } = await setup({
      ...recording,
      // The newer build completes between the older build's look and its call to GitHub.
      async updateCheckRun(...call) {
        if (recording.updates.length === 0) await create('newer');
        return recording.updateCheckRun(...call);
      },
    });

    await syncCheckRun(deps, project, { ...older, checkRunId: 901 });

    expect(
      recording.updates.map((update) => [update.name, update.state.summary, update.detailsUrl]),
    ).toEqual([
      ['targus/ios', 'All visual changes approved', 'https://targus.test/builds/older'],
      ['targus/ios', '3 changes awaiting review', 'https://targus.test/builds/newer'],
    ]);
  });
});
