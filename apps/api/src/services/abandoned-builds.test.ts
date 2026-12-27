import { describe, expect, it } from 'vitest';

import {
  createBuildRequest,
  imageHash,
  newProject,
  resultsRequest,
  sha,
  storyResult,
} from '../../test/support/fixtures.ts';
import { createRecordingGitHub, type RecordingGitHub } from '../../test/support/github-recorder.ts';
import { asProject, createTestDeps } from '../../test/support/in-memory.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { deliver, notifiedProject } from '../../test/support/webhooks.ts';
import { failAbandonedBuilds } from './abandoned-builds.ts';
import { createBuild, getBuild, listBuilds } from './build.service.ts';
import { sendDueChecks } from './check-repair.ts';
import { submitResults } from './results.service.ts';
import { approveAll } from './review.service.ts';

const hour = 3_600_000;

/** A project with a build that was just opened. */
async function setup(github: RecordingGitHub = createRecordingGitHub(), installationId = 42) {
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('dead', { installationId }));
  const { build } = await createBuild(deps, project, createBuildRequest(sha('a')));
  const checks = () => github.updates.map(({ state }) => state.summary);
  return { deps, github, project, build, checks };
}

describe('the check of a build that was just opened', () => {
  it('says that it is capturing, and links to the build', async () => {
    const { github, build } = await setup();

    expect(github.updates).toEqual([
      {
        target: { installationId: 42, repo: 'org-dead/app', headSha: sha('a') },
        name: 'targus/ios',
        state: { status: 'in_progress', summary: 'Capturing' },
        detailsUrl: `https://targus.test/builds/${build.id}`,
      },
    ]);
    // Whoever stores the results still creates the check run.
    expect(github.creates).toEqual([]);
  });

  it('does not keep the build from opening when GitHub is down', async () => {
    const { deps, build } = await setup(createRecordingGitHub([], { failUpdates: true }));

    expect(build.number).toBe(1);
    expect(deps.log.warnings).toEqual([
      { event: 'check_run_report_failed', reason: 'GitHub is down' },
    ]);
  });

  it('is left alone by a replay for a build that has its results', async () => {
    const { deps, github, project } = await setup();
    const keyed = createBuildRequest(sha('b'), { idempotencyKey: 'run-1' });
    const { build } = await createBuild(deps, project, keyed);
    const results = [storyResult('s')];
    await markUploaded(deps.images, project.id, results);
    await submitResults(deps, project, build.id, resultsRequest(results));
    const sent = github.updates.length;

    await createBuild(deps, project, keyed);

    expect(github.updates).toHaveLength(sent);
  });
});

describe('a build whose run died', () => {
  it('is failed after two hours, once, with its check', async () => {
    const { deps, github, project, build, checks } = await setup();
    deps.clock.advance(2 * hour);
    expect(await failAbandonedBuilds(deps)).toBe(0);
    deps.clock.advance(1);

    expect(await failAbandonedBuilds(deps)).toBe(1);
    expect(await failAbandonedBuilds(deps)).toBe(0);

    expect(checks()).toEqual(['Capturing']);
    expect(github.creates.map(({ state }) => state)).toEqual([
      { status: 'completed', conclusion: 'failure', summary: 'The run did not finish' },
    ]);
    expect(await getBuild(deps, asProject(project), build.id)).toMatchObject({
      build: { status: 'failed', abandonedAt: deps.clock.now().toISOString() },
      summary: { status: 'failed', conclusion: 'failure', errorCount: 0 },
    });
  });

  it('is shown as failed before the job has got to it', async () => {
    const { deps, project, build } = await setup();
    const reviewer = await signInReviewer(deps, 'octocat');
    deps.clock.advance(2 * hour + 1);
    const dead = {
      build: { status: 'failed', abandonedAt: '2026-01-01T02:00:00.000Z' },
      summary: { status: 'failed', conclusion: 'failure' },
    };

    expect(await getBuild(deps, asProject(project), build.id)).toMatchObject(dead);
    expect((await listBuilds(deps, reviewer, project.id)).builds).toMatchObject([dead]);
  });

  it('gets no check when it is days old, or its project is gone', async () => {
    const { deps, project, checks } = await setup();
    deps.clock.advance(25 * hour);
    await failAbandonedBuilds(deps);
    await createBuild(deps, project, createBuildRequest(sha('b')));
    await deps.projects.markDeleted(project.id, deps.clock.now());
    deps.clock.advance(3 * hour);

    expect(await failAbandonedBuilds(deps)).toBe(1);

    expect(checks()).toEqual(['Capturing', 'Capturing']);
  });
});

describe('a build that was given up', () => {
  it('has its check sent an hour later when GitHub was down', async () => {
    const github = createRecordingGitHub([], { failCreates: 1 });
    const { deps } = await setup(github);
    deps.clock.advance(3 * hour);
    await failAbandonedBuilds(deps);
    expect(github.creates).toEqual([]);

    deps.clock.advance(hour);

    expect(await sendDueChecks(deps)).toBe(1);
    expect(github.creates.map(({ state }) => state.summary)).toEqual(['The run did not finish']);
    expect(await sendDueChecks(deps)).toBe(0);
  });

  it('has its check sent later when the run that failed it could not finish', async () => {
    const { deps, github, project } = await setup();
    await createBuild(deps, project, createBuildRequest(sha('b')));
    await createBuild(deps, project, createBuildRequest(sha('c')));
    const findById = deps.projects.findById.bind(deps.projects);
    let asked = 0;
    deps.projects.findById = (id) => {
      asked += 1;
      return asked === 2 ? Promise.reject(new Error('the database is away')) : findById(id);
    };
    deps.clock.advance(3 * hour);

    expect(await failAbandonedBuilds(deps)).toBe(3);
    expect(github.creates.map(({ target }) => target.headSha)).toEqual([sha('a'), sha('c')]);

    deps.clock.advance(hour);
    expect(await sendDueChecks(deps)).toBe(1);
    expect(github.creates.map(({ target }) => target.headSha)).toContain(sha('b'));
  });

  it('is not left due when nobody waits for its check', async () => {
    const { deps, build } = await setup();
    deps.clock.advance(25 * hour);

    await failAbandonedBuilds(deps);

    expect((await deps.builds.findAnyById(build.id))?.checkDueAt).toBeNull();
  });

  it('cannot be reviewed, which would make it one that passed', async () => {
    const { deps, build } = await setup(createRecordingGitHub(['octocat']));
    const reviewer = await signInReviewer(deps, 'octocat');
    deps.clock.advance(3 * hour);
    await failAbandonedBuilds(deps);

    await expect(approveAll(deps, reviewer, build.id)).rejects.toMatchObject({ code: 'conflict' });
  });
});

describe('the results of a build that was given up', () => {
  it('are still taken, and count as any others', async () => {
    const { deps, github, project, build } = await setup();
    deps.clock.advance(3 * hour);
    await failAbandonedBuilds(deps);
    const results = [storyResult('s', { imageHash: imageHash('1') })];
    await markUploaded(deps.images, project.id, results);

    const response = await submitResults(deps, project, build.id, resultsRequest(results));
    const replay = await submitResults(deps, project, build.id, resultsRequest(results));

    expect(response.summary.status).toBe('accepted');
    expect(replay.summary).toEqual(response.summary);
    expect(github.creates.at(-1)?.state.summary).toBe(
      'First build: 1 snapshot is now the baseline',
    );
    expect(await getBuild(deps, asProject(project), build.id)).toMatchObject({
      build: { abandonedAt: null },
    });
  });
});

describe('the news of a build whose run died', () => {
  const day = 24 * hour;

  it('is told to the webhooks as a failure, but not when it died long ago', async () => {
    const setup = await notifiedProject('died');
    const { deps, project } = setup;
    await createBuild(deps, project, createBuildRequest(sha('a')));
    deps.clock.advance(2 * day);
    await createBuild(deps, project, createBuildRequest(sha('b')));
    deps.clock.advance(3 * hour);

    expect(await failAbandonedBuilds(deps)).toBe(2);

    expect(await deliver(deps, project.id)).toMatchObject([
      { type: 'build.failed', data: { outcome: 'unfinished', build: { number: 2 } } },
    ]);
  });
});
