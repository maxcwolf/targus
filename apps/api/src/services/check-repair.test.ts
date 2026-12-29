import { GetBuildResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newProject } from '../../test/support/fixtures.ts';
import { createRecordingGitHub, type RecordingGitHub } from '../../test/support/github-recorder.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { getBuild } from './build.service.ts';
import { sendDueChecks } from './check-repair.ts';
import { approveAll, reviewSnapshot, reviewSnapshots } from './review.service.ts';

/** A GitHub that can be down, and the last status it took. */
function flakyGitHub() {
  const github = createRecordingGitHub(['octocat', 'hubot']);
  const state = { down: false };
  const refuse = () => Promise.reject(new Error('GitHub is down'));
  const flaky: RecordingGitHub = {
    ...github,
    createCheckRun: (...args) => (state.down ? refuse() : github.createCheckRun(...args)),
    updateCheckRun: (...args) => (state.down ? refuse() : github.updateCheckRun(...args)),
  };
  return { github: flaky, state, last: () => github.updates.at(-1)?.state.status };
}

/** A build whose last change was approved while GitHub was down, which is up again. */
async function approvedDuringOutage(key: string) {
  const { github, state, last } = flakyGitHub();
  const setup = await reviewedProject(key, github);
  const { deps, project, octocat } = setup;
  await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
  state.down = true;
  const response = await approveAll(deps, octocat, 'b1');
  expect(response.summary.status).toBe('accepted');
  state.down = false;
  const read = () => getBuild(deps, { kind: 'reviewer', reviewer: octocat }, 'b1');
  return { ...setup, state, last, read };
}

describe('a check GitHub could not be told of', () => {
  it.each([
    ['approving everything again', approveAll],
    [
      'approving the component again',
      (deps, reviewer, buildId) =>
        reviewSnapshots(deps, reviewer, buildId, { decision: 'approve', snapshotIds: ['b1-a'] }),
    ],
    [
      'approving the story again',
      (deps, reviewer) => reviewSnapshot(deps, reviewer, 'b1-a', 'approve'),
    ],
  ] satisfies [string, (...args: Parameters<typeof approveAll>) => Promise<unknown>][])(
    'is sent by %s',
    async (_name, again) => {
      const { deps, octocat, last } = await approvedDuringOutage('again');

      await again(deps, octocat, 'b1');

      expect(last()).toBe('completed');
      expect((await deps.builds.findAnyById('b1'))?.checkDueAt).toBeNull();
    },
  );

  it('is sent by opening the build, but not while the review may still be sending it', async () => {
    const { deps, last, read } = await approvedDuringOutage('open');

    const atOnce = await read();
    expect(GetBuildResponse.parse(atOnce)).toEqual(atOnce);
    expect([atOnce.checkOutdated, last()]).toEqual([true, undefined]);

    deps.clock.advance(5_000);
    expect([(await read()).checkOutdated, last()]).toEqual([false, 'completed']);
  });
});

describe('a check that stays out of reach', () => {
  it('is asked for once in a while as long as GitHub is down', async () => {
    const { deps, state, github, read } = await approvedDuringOutage('down');
    state.down = true;
    deps.clock.advance(5_000);

    expect((await read()).checkOutdated).toBe(true);
    expect((await read()).checkOutdated).toBe(true);

    const failures = deps.log.warnings.filter(({ event }) => event === 'check_run_update_failed');
    expect(failures).toHaveLength(2);
    expect(github.updates).toEqual([]);
  });

  it('is sent by the timer, which does not stop at a project that is gone', async () => {
    const { deps, last } = await approvedDuringOutage('timer');
    const gone = await deps.projects.create(newProject('timer-gone', { installationId: 43 }));
    await reviewableBuild(deps, gone, 'b2', [changed('a', '2')]);
    await deps.builds.setCheckDue(['b2'], new Date(0));
    await deps.projects.markDeleted(gone.id, deps.clock.now());
    deps.clock.advance(60_000);

    await sendDueChecks(deps);

    expect(last()).toBe('completed');
    expect(deps.builds.builds.map(({ checkDueAt }) => checkDueAt)).toEqual([null, null]);
  });
});

describe('the check of a project without the GitHub App', () => {
  it('is never due', async () => {
    const { deps, project } = await reviewedProject('no-app');
    const without = { ...project, org: { ...project.org, installationId: null } };
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await deps.builds.setCheckDue(['b1'], new Date(0));
    deps.projects.findById = () => Promise.resolve(without);

    await sendDueChecks(deps);

    expect((await deps.builds.findAnyById('b1'))?.checkDueAt).toBeNull();
  });
});
