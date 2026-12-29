import type { SkipReviewRequest } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newBuild, newProject, sha, tallyOf } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { NoopGitHubClient } from '../adapters/github-client.adapter.ts';
import { skipReview } from './skip.service.ts';

const ios: SkipReviewRequest = {
  ...{ sha: sha('a'), platform: 'ios', target: '' },
  ...{ outcome: 'skipped', ciUrl: null },
};

async function setup(github = createRecordingGitHub(), installationId: number | null = 42) {
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('skip', { installationId }));
  const addBuild = (id: string) =>
    deps.builds.create(
      newBuild(id, project.id, { status: 'pending', baselineBuildId: 'b0' }),
      tallyOf({ changed: 1 }, { pendingCount: 1 }),
    );
  return { deps, github, project, addBuild };
}

describe('skipReview', () => {
  it('posts a passing check on the commit that links to the project, and stores no build', async () => {
    const { deps, github, project } = await setup();

    expect(await skipReview(deps, project, { ...ios, target: 'dark' })).toEqual({
      check: 'targus/ios (dark)',
      notPosted: null,
    });

    expect(github.creates).toEqual([
      {
        target: { installationId: 42, repo: project.repo, headSha: sha('a') },
        name: 'targus/ios (dark)',
        state: {
          status: 'completed',
          conclusion: 'success',
          summary: 'Skipped: nothing to review for this commit',
        },
        detailsUrl: `https://targus.test/projects/${project.id}`,
      },
    ]);
    expect(deps.builds.builds).toEqual([]);
  });

  it('leaves the check to a build the commit already has', async () => {
    const { deps, github, project, addBuild } = await setup();
    await addBuild('b1');

    expect(await skipReview(deps, project, ios)).toEqual({
      check: 'targus/ios',
      notPosted: 'has_build',
    });
    expect(github.creates).toEqual([]);
    expect((await skipReview(deps, project, { ...ios, platform: 'web' })).notPosted).toBeNull();
  });

  it('is not stopped by a build that has no results, or whose run died', async () => {
    const { deps, project } = await setup();
    const abandonedAt = deps.clock.now().toISOString();
    await deps.builds.create(newBuild('waiting', project.id));
    await deps.builds.create(newBuild('dead', project.id, { status: 'failed', abandonedAt }));

    expect((await skipReview(deps, project, ios)).notPosted).toBeNull();
  });
});

describe('skipReview of a run that did not finish', () => {
  const failed: SkipReviewRequest = { ...ios, outcome: 'failed' };

  it('fails the check, and links to the CI job', async () => {
    const { deps, github, project } = await setup();
    const ciUrl = 'https://ci.example.com/jobs/7';

    expect((await skipReview(deps, project, { ...failed, ciUrl })).notPosted).toBeNull();
    await skipReview(deps, project, failed);

    expect(github.creates[0]?.state).toEqual({
      status: 'completed',
      conclusion: 'failure',
      summary: 'The run did not finish',
    });
    expect(github.creates.map(({ detailsUrl }) => detailsUrl)).toEqual([
      ciUrl,
      `https://targus.test/projects/${project.id}`,
    ]);
  });

  it('leaves the check of a build with results alone, but not of one still without', async () => {
    const { deps, github, project, addBuild } = await setup();
    await deps.builds.create(newBuild('waiting', project.id));
    expect((await skipReview(deps, project, failed)).notPosted).toBeNull();

    await addBuild('b1');
    expect((await skipReview(deps, project, failed)).notPosted).toBe('has_build');
    expect(github.creates).toHaveLength(1);
  });
});

describe('skipReview that cannot stand', () => {
  it('puts the check back when the results of a build arrive while GitHub answers', async () => {
    const github = createRecordingGitHub();
    const { deps, project, addBuild } = await setup(github);
    const create = github.createCheckRun.bind(github);
    github.createCheckRun = async (...args) => {
      const created = await create(...args);
      await addBuild('b1');
      // Whoever sent the results is still creating the check, and will not look at ours.
      await deps.builds.claimCheckRun('b1', deps.clock.now(), new Date(0));
      return created;
    };

    expect((await skipReview(deps, project, ios)).notPosted).toBe('has_build');
    expect(github.updates.map(({ state }) => state.status)).toEqual(['in_progress']);
  });

  it('says why there is no check when it could not be sent', async () => {
    const down = await setup(createRecordingGitHub([], { failCreates: 1 }));
    const apart = await setup(createRecordingGitHub(), null);
    const plain = await setup();
    const withoutApp = { ...plain.deps, github: new NoopGitHubClient() };

    expect((await skipReview(down.deps, down.project, ios)).notPosted).toBe('failed');
    expect((await skipReview(apart.deps, apart.project, ios)).notPosted).toBe('no_installation');
    expect((await skipReview(withoutApp, plain.project, ios)).notPosted).toBe('no_github_app');
  });
});
