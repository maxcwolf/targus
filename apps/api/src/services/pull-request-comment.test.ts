import { commentMarker } from '@targus/core';
import { describe, expect, it, vi } from 'vitest';

import { prBuildRequest, sha, storyResult } from '../../test/support/fixtures.ts';
import { createRecordingGitHub, type RecordingGitHub } from '../../test/support/github-recorder.ts';
import { asProject } from '../../test/support/in-memory.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { NoopGitHubClient } from '../adapters/github-client.adapter.ts';
import { announceResults } from './announce.ts';
import { createBuild, listSnapshots } from './build.service.ts';
import { syncCheckRun } from './check-run.ts';
import { deliverDueNotifications, deliverProjectNotifications } from './deliver-notifications.ts';
import { quarantineStory, releaseStory } from './quarantine.service.ts';
import { submitResults } from './results.service.ts';
import { approveAll, reviewSnapshot } from './review.service.ts';

const members = ['octocat', 'hubot'];

/** A project that comments on its pull requests, and a build of it that has been told of. */
async function commenting(key: string, github: RecordingGitHub = createRecordingGitHub(members)) {
  const setup = await reviewedProject(key, github);
  const { deps } = setup;
  await deps.projects.update(setup.project.id, { prComments: true });
  const project = { ...setup.project, prComments: true };
  const report = async (
    id: string,
    stories: Parameters<typeof reviewableBuild>[3],
    line: Parameters<typeof reviewableBuild>[4] = {},
  ) => {
    await reviewableBuild(deps, project, id, stories, line);
    const build = await deps.builds.findAnyById(id);
    if (build !== null) await announceResults(deps, project, build);
  };
  const send = () => deliverProjectNotifications(deps, project.id);
  return { ...setup, project, report, send };
}

const refusal = (status: number) => Object.assign(new Error('from GitHub'), { status });

describe('the comment on a pull request', () => {
  it('is written once, then changed in place as builds come and are reviewed', async () => {
    const { deps, github, project, octocat, report, send } = await commenting('comment');
    await report('b1', [changed('a', '2')]);
    await send();
    await report('b2', [changed('a', '2')], { platform: 'android' });
    await send();
    await approveAll(deps, octocat, 'b1');
    await send();

    expect(github.comments.map(({ comment }) => comment.id)).toEqual([null, 501, 501]);
    const [first, second, third] = github.comments;
    const target = { installationId: 42, repo: project.repo };
    expect(first).toMatchObject({ target, prNumber: 7 });
    expect(first?.comment.marker).toBe(commentMarker(project.id));
    expect(first?.comment.body).toContain('https://targus.test/builds/b1');
    expect(second?.comment.body).toContain('Android');
    expect(third?.comment.body).toContain('pproved');
  });

  it('is not sent again when it would say the same', async () => {
    const { github, project, deps, report, send } = await commenting('same');
    await report('b1', [changed('a', '2')]);
    await send();
    const build = await deps.builds.findAnyById('b1');
    if (build !== null) await announceResults(deps, project, build);

    expect(await send()).toBe(1);
    expect(github.comments).toHaveLength(1);
  });

  it('is not begun for a pull request without any changes, a branch, or with the setting off', async () => {
    const { github, project, deps, report, send } = await commenting('nothing');
    await report('b1', [{ storyId: 'a', state: 'unchanged' }]);
    await report('b2', [changed('a', '2')], { branch: 'main', prNumber: null });
    await send();
    expect(github.comments).toEqual([]);

    await report('b3', [changed('a', '3')]);
    await deps.projects.update(project.id, { prComments: false });
    await send();
    expect(github.comments).toEqual([]);
  });
});

const last = (github: RecordingGitHub) => github.comments.at(-1)?.comment.body ?? '';

describe('a row of the comment', () => {
  it('says what the check says of all the devices of a commit', async () => {
    const { deps, github, project, octocat, report, send } = await commenting('devices');
    const commit = { sha: sha('c'), baselineBuildId: 'b0' };
    await report('b1', [changed('a', '2')], { ...commit, device: 'iPhone 17' });
    await report('b2', [{ storyId: 'a', state: 'unchanged' }], { ...commit, device: 'iPad' });
    await send();

    expect(last(github)).toContain('**targus: visual changes need review**');
    const row = '| iOS | [Needs review](https://targus.test/builds/b1) | 1 changed | 1 |';
    expect(last(github)).toContain(row);
    const build = await deps.builds.findAnyById('b2');
    if (build !== null) await syncCheckRun(deps, project, build);
    expect(github.updates.at(-1)).toMatchObject({
      state: { summary: '1 change awaiting review' },
      detailsUrl: 'https://targus.test/builds/b1',
    });

    await approveAll(deps, octocat, 'b1');
    await send();
    expect(last(github)).toContain('**targus: visual changes are approved**');
  });

  it('keeps the last whole build when somebody then runs a few stories only', async () => {
    const { deps, github, project, report, send } = await commenting('filtered');
    await report('b1', [changed('a', '2'), changed('b', '2')]);
    await send();
    const { build } = await createBuild(deps, project, prBuildRequest(sha('b')));
    const results = [storyResult('c', { state: 'unchanged' })];
    await markUploaded(deps.images, project.id, results);
    const skipped = [{ storyId: 'a', reason: 'filter' as const }];
    const request = { durationMs: 1, skipped, maxDiffPixels: 20, results, autoAccept: false };
    await submitResults(deps, project, build.id, request);
    await send();

    expect(github.comments).toHaveLength(1);
    expect(last(github)).toContain('[Needs review](https://targus.test/builds/b1) | 2 changed');
  });

  it('is not written again by an approval that leaves the build waiting', async () => {
    const { deps, octocat, report, send } = await commenting('half');
    await report('b1', [changed('a', '2'), changed('b', '2')]);
    await send();
    const revs = () => deps.notifications.rows.map(({ rev }) => rev);
    expect(revs()).toEqual([1]);

    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect(revs()).toEqual([1]);
    await reviewSnapshot(deps, octocat, 'b1-b', 'approve');
    expect(revs()).toEqual([2]);
  });
});

describe('the comment and a quarantine', () => {
  it('follows the check when a story is quarantined, and released again', async () => {
    const { github, deps, octocat, report, send } = await commenting('quarantined');
    await report('b1', [changed('a', '2')], { baselineBuildId: 'b0' });
    await send();

    await quarantineStory(deps, octocat, 'b1-a', { reason: 'Flaky', allVariants: false });
    await send();
    expect(last(github)).toContain('**targus: no visual changes**');
    expect(last(github)).toContain('| 1 quarantined |');

    await releaseStory(deps, octocat, 'b1-a');
    await send();
    expect(last(github)).toContain('**targus: visual changes need review**');
  });

  it('follows a build the quarantine did not reach once somebody opens it', async () => {
    const { github, project, deps, octocat, report, send } = await commenting('opened');
    // A quarantine counts the build it is made in and five others again at once.
    for (const number of [1, 2, 3, 4, 5, 6, 7]) {
      await report(`b${String(number)}`, [changed('a', '2')], { prNumber: number });
    }
    await send();
    const ofFirst = () => github.comments.filter(({ prNumber }) => prNumber === 1);
    await quarantineStory(deps, octocat, 'b7-a', { reason: 'Flaky', allVariants: false });
    await send();
    expect(ofFirst()).toHaveLength(1);

    await listSnapshots(deps, asProject(project), 'b1');
    await send();

    expect(ofFirst().at(-1)?.comment.body).toContain('**targus: no visual changes**');
  });
});

describe('a review of a build somebody else has just changed', () => {
  it('is judged by what the build was right before it, not when it was read', async () => {
    const { deps, octocat, hubot, report, send } = await commenting('stale');
    await report('b1', [changed('a', '2')]);
    await approveAll(deps, octocat, 'b1');
    const approved = await deps.builds.findAnyById('b1');
    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');
    await send();
    const [before] = deps.notifications.rows.map(({ rev }) => rev);
    vi.spyOn(deps.builds, 'findAnyById').mockResolvedValueOnce(approved);

    await approveAll(deps, hubot, 'b1');

    expect(deps.notifications.rows.map(({ rev }) => rev)).toEqual([(before ?? 0) + 1]);
  });
});

describe('a comment GitHub does not take', () => {
  it('is tried again when GitHub is away or busy', async () => {
    const failComments = [new Error('offline'), refusal(429), refusal(502)];
    const github = createRecordingGitHub(members, { failComments });
    const { deps, report, send } = await commenting('busy', github);
    await report('b1', [changed('a', '2')]);

    await send();
    for (const minutes of [1, 10, 60]) {
      deps.clock.advance(minutes * 60_000);
      await deliverDueNotifications(deps);
    }

    expect(github.comments).toHaveLength(1);
    expect(deps.log.warnings.map(({ reason }) => reason)).toEqual([
      'offline',
      'github 429',
      'github 502',
    ]);
  });

  it('is left when the App may not comment, until the next build', async () => {
    const github = createRecordingGitHub(members, { failComments: [refusal(403)] });
    const { deps, report, send } = await commenting('refused', github);
    await report('b1', [changed('a', '2')]);
    await send();
    deps.clock.advance(24 * 3_600_000);
    expect(await deliverDueNotifications(deps)).toBe(0);

    await report('b2', [changed('a', '3')]);
    await send();
    expect(github.comments).toHaveLength(1);
  });

  it('is nothing to a server without a GitHub App', async () => {
    const { deps, report } = await commenting('no-app');
    await report('b1', [changed('a', '2')]);

    await deliverDueNotifications({ ...deps, github: new NoopGitHubClient() });

    expect(deps.notifications.rows).toMatchObject([{ remoteId: null, state: '', dueAt: null }]);
    expect(deps.log.warnings).toEqual([]);
  });
});
