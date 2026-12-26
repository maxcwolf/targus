import { describe, expect, it } from 'vitest';

import { newBuild, newProject, tallyOf } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { createTestDeps, type TestDeps } from '../../test/support/in-memory.ts';
import { syncCheckRun } from './check-run.ts';

const denied = tallyOf({ changed: 1 }, { deniedCount: 1 });
const pending = tallyOf({ changed: 1 }, { pendingCount: 1 });
const approved = tallyOf({ changed: 1 });
const deniedState = { status: 'completed', conclusion: 'failure', summary: '1 change denied' };
const compared = { status: 'pending', baselineBuildId: 'b0' } as const;

/** A project with one build, whose only change was denied. */
async function setup(installationId: number | null, github = createRecordingGitHub()) {
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('sync', { installationId }));
  const build = await deps.builds.create(newBuild('b1', project.id, compared), denied);
  return { deps, github, project, build };
}

/** What a review of `b1` that commits now would store. */
function review(deps: TestDeps, tally: typeof denied): void {
  const [build] = deps.builds.builds;
  if (build !== undefined) deps.builds.builds[0] = { ...build, tally };
}

describe('syncCheckRun', () => {
  it('sends what the build is stored as to its check run', async () => {
    const { deps, github, project, build } = await setup(42);

    await syncCheckRun(deps, project, { ...build, checkRunId: 901 });

    expect(github.updates).toEqual([
      {
        target: { installationId: 42, repo: 'org-sync/app', headSha: build.sha },
        name: 'targus/ios',
        state: deniedState,
        detailsUrl: `https://targus.test/builds/${build.id}`,
      },
    ]);
  });

  it('creates and stores the check run when the build has none', async () => {
    const { deps, github, project, build } = await setup(42);

    await syncCheckRun(deps, project, build);

    expect(github.creates).toEqual([
      {
        target: { installationId: 42, repo: 'org-sync/app', headSha: build.sha },
        name: 'targus/ios',
        state: deniedState,
        detailsUrl: 'https://targus.test/builds/b1',
      },
    ]);
    expect(github.updates).toEqual([]);
    expect(deps.builds.builds[0]?.checkRunId).toBe(901);
  });
});

describe('syncCheckRun without its check run', () => {
  it('skips an org without an installation, with or without a check run', async () => {
    const { deps, github, project, build } = await setup(null);

    await syncCheckRun(deps, project, build);
    await syncCheckRun(deps, project, { ...build, checkRunId: 901 });

    expect(github.creates).toEqual([]);
    expect(github.updates).toEqual([]);
  });

  it('logs and carries on when GitHub fails', async () => {
    const github = createRecordingGitHub([], { failUpdates: true });
    const { deps, project, build } = await setup(42, github);

    await expect(
      syncCheckRun(deps, project, { ...build, checkRunId: 901 }),
    ).resolves.toBeUndefined();
    expect(deps.log.warnings).toEqual([
      { event: 'check_run_update_failed', reason: 'GitHub is down' },
    ]);
  });

  it('updates a check run another request created since the build was read', async () => {
    const { deps, github, project, build } = await setup(42);
    await deps.builds.setCheckRunId('b1', 902);

    await syncCheckRun(deps, project, build);

    expect(github.creates).toEqual([]);
    expect(github.updates.map(({ state }) => state)).toEqual([deniedState]);
  });
});

describe('syncCheckRun while another review commits', () => {
  it('sends the state again that was stored while GitHub was called', async () => {
    const github = createRecordingGitHub();
    const { deps, project, build } = await setup(42, {
      ...github,
      updateCheckRun: (...call) => {
        review(deps, approved);
        return github.updateCheckRun(...call);
      },
    });

    await syncCheckRun(deps, project, { ...build, checkRunId: 901 });

    expect(github.updates.map((update) => update.state.summary)).toEqual([
      '1 change denied',
      'All visual changes approved',
    ]);
  });

  it('follows a check run it created in the same way', async () => {
    const github = createRecordingGitHub();
    const { deps, project, build } = await setup(42, {
      ...github,
      createCheckRun: (...call) => {
        review(deps, pending);
        return github.createCheckRun(...call);
      },
    });

    await syncCheckRun(deps, project, build);

    expect(github.creates.map((create) => create.state.summary)).toEqual(['1 change denied']);
    expect(github.updates.map((update) => update.state.summary)).toEqual([
      '1 change awaiting review',
    ]);
  });

  it('gives up, with a warning, when the state never stays the same', async () => {
    const github = createRecordingGitHub();
    const { deps, project, build } = await setup(42, {
      ...github,
      updateCheckRun: async (...call) => {
        await github.updateCheckRun(...call);
        review(deps, github.updates.length % 2 === 0 ? denied : pending);
      },
    });

    await syncCheckRun(deps, project, { ...build, checkRunId: 901 });

    expect(github.updates).toHaveLength(5);
    expect(deps.log.warnings).toEqual([{ event: 'check_run_update_superseded', attempts: 5 }]);
  });
});

describe('syncCheckRun names', () => {
  it('names a check after the platform and target, on an update too', async () => {
    const { deps, github, project } = await setup(42);
    const scope = { platform: 'web', target: 'dark' } as const;
    const web = await deps.builds.create(newBuild('w1', project.id, { ...compared, ...scope }));

    await syncCheckRun(deps, project, web);
    await syncCheckRun(deps, project, { ...web, checkRunId: 901 });

    expect(github.creates.map((create) => create.name)).toEqual(['targus/web (dark)']);
    expect(github.updates.map(({ name, detailsUrl }) => [name, detailsUrl])).toEqual([
      ['targus/web (dark)', github.creates[0]?.detailsUrl],
    ]);
  });
});
