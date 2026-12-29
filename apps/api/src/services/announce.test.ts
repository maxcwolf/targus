import { describe, expect, it, vi } from 'vitest';

import { newProject, prBuildRequest, sha, storyResult } from '../../test/support/fixtures.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { changed, reviewableBuild } from '../../test/support/reviews.ts';
import { addWebhook, deliver, inShort, notifiedProject } from '../../test/support/webhooks.ts';
import { announceResults, announceUnfinished } from './announce.ts';
import { createBuild } from './build.service.ts';
import { addComment, replyToThread } from './comment.service.ts';
import { quarantineStory, releaseStory } from './quarantine.service.ts';
import { submitResults } from './results.service.ts';
import { approveAll, reviewSnapshot, reviewSnapshots } from './review.service.ts';

type Setup = Awaited<ReturnType<typeof notifiedProject>>;

/** A build whose results have come and been told of. */
async function reported(setup: Setup, id: string, stories: Parameters<typeof reviewableBuild>[3]) {
  const { deps, project } = setup;
  await reviewableBuild(deps, project, id, stories);
  const build = await deps.builds.findAnyById(id);
  if (build === null) throw new Error(`no build ${id}`);
  await announceResults(deps, project, build);
  return build;
}

const told = async ({ deps, project }: Setup) => (await deliver(deps, project.id)).map(inShort);

/** A build that waits for its results, and a function that sends them. */
async function submitted({ deps, project }: Setup) {
  const { build } = await createBuild(deps, project, prBuildRequest(sha('a')));
  const results = [storyResult('a'), storyResult('b')];
  await markUploaded(deps.images, project.id, results);
  const request = { durationMs: 1, skipped: [], maxDiffPixels: 20, results };
  const submit = (autoAccept = false) =>
    submitResults(deps, project, build.id, { ...request, autoAccept });
  return { submit };
}

describe('the news of results', () => {
  it('is told once, however often the CLI sends the results', async () => {
    const setup = await notifiedProject('results');
    const { submit } = await submitted(setup);

    await submit();
    expect(setup.deps.delivering).toEqual([setup.project.id]);
    expect(await told(setup)).toEqual(['#1 build.needs_review']);

    await submit();
    expect(await told(setup)).toEqual([]);
  });

  it('is remembered before GitHub is told, which can take long or fail', async () => {
    const setup = await notifiedProject('before-github');
    const { submit } = await submitted(setup);
    const remembered: number[] = [];
    const createCheckRun = setup.github.createCheckRun.bind(setup.github);
    setup.github.createCheckRun = (...args) => {
      remembered.push(setup.deps.notifications.rows.length);
      return createCheckRun(...args);
    };

    await submit();

    expect(remembered).toEqual([1]);
  });

  it('is not told of a run that accepts its changes by itself', async () => {
    const setup = await notifiedProject('auto-accept');
    const { submit } = await submitted(setup);

    expect(await submit(true)).toMatchObject({ summary: { status: 'accepted' } });

    expect(await told(setup)).toEqual([]);
  });
});

describe('results that cannot be told of', () => {
  it('never fails the results, and says so in the log', async () => {
    const setup = await notifiedProject('no-store');
    const { submit } = await submitted(setup);
    setup.deps.notifications.record = () => Promise.reject(new Error('no room'));

    expect(await submit()).toMatchObject({ summary: { status: 'pending' } });

    expect(setup.deps.log.warnings).toMatchObject([{ event: 'notification_record_failed' }]);
    expect(setup.deps.delivering).toEqual([]);
  });

  it('is made up for by the retry of the CLI when the first attempt died before it', async () => {
    const setup = await notifiedProject('died');
    const { submit } = await submitted(setup);
    const { notifications } = setup.deps;
    vi.spyOn(notifications, 'record').mockRejectedValueOnce(new Error('gone'));

    await submit();
    expect(await told(setup)).toEqual([]);
    await submit();

    expect(await told(setup)).toEqual(['#1 build.needs_review']);
  });

  it('reads and remembers nothing for a project without webhooks or comments', async () => {
    const setup = await notifiedProject('none');
    const project = await setup.deps.projects.create(newProject('quiet'));
    setup.deps.builds.readForReview = () => Promise.reject(new Error('must not be read'));
    await reviewableBuild(setup.deps, project, 'q1', [changed('a', '2')]);
    const build = await setup.deps.builds.findAnyById('q1');
    if (build !== null) await announceResults(setup.deps, project, build);

    expect(setup.deps.notifications.rows).toEqual([]);
    expect(setup.deps.log.warnings).toEqual([]);
    expect(setup.deps.delivering).toEqual([]);
  });
});

describe('the news of a review', () => {
  it('is one message for several single approvals and the last one, by whoever made it', async () => {
    const setup = await notifiedProject('one-by-one');
    const { deps, project, octocat, hubot } = setup;
    await reported(setup, 'b1', [changed('a', '2'), changed('b', '3')]);
    await told(setup);

    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect(await told(setup)).toEqual([]);
    await reviewSnapshot(deps, hubot, 'b1-b', 'approve');

    expect(await deliver(deps, project.id)).toMatchObject([
      { type: 'build.reviewed', data: { outcome: 'approved', by: 'hubot', build: { number: 1 } } },
    ]);
  });

  it('is told of a push after a partial approval only when it brings new changes', async () => {
    const setup = await notifiedProject('partial');
    await reported(setup, 'b1', [changed('a', '2'), changed('b', '3')]);
    await told(setup);
    await reviewSnapshot(setup.deps, setup.octocat, 'b1-a', 'approve');

    await reported(setup, 'b2', [changed('b', '3')]);
    expect(await told(setup)).toEqual([]);

    await reported(setup, 'b3', [changed('b', '4')]);
    expect(await told(setup)).toEqual(['#3 build.needs_review']);
  });

  it('is told of the later builds an approval reaches too, on their own lines', async () => {
    const setup = await notifiedProject('later-news');
    const { deps, project, octocat } = setup;
    await reported(setup, 'b1', [changed('a', '2')]);
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')], {
      branch: 'other',
      prNumber: 8,
    });
    await told(setup);

    await approveAll(deps, octocat, 'b1');

    expect((await deliver(deps, project.id)).map((event) => event.data)).toMatchObject([
      { build: { number: 1 }, by: 'octocat', outcome: 'approved' },
      { build: { number: 2 }, by: 'octocat', outcome: 'approved' },
    ]);
  });
});

describe('news that crosses other news', () => {
  it('does not lose an approval to results that are told of right before it', async () => {
    const setup = await notifiedProject('crossing');
    const { deps, project, octocat } = setup;
    const build = await reported(setup, 'b1', [changed('a', '2')]);
    await told(setup);
    // The review is stored, and the CLI sends the results again before the review is recorded.
    const record = deps.notifications.record.bind(deps.notifications);
    vi.spyOn(deps.notifications, 'record').mockImplementationOnce(async (...review) => {
      await announceResults(deps, project, build);
      await record(...review);
    });

    await approveAll(deps, octocat, 'b1');

    expect(await told(setup)).toEqual(['#1 build.reviewed approved']);
  });
});

describe('a quarantine', () => {
  it('says nothing, and takes back a message that asks for what nobody has to review', async () => {
    const setup = await notifiedProject('quarantine');
    const { deps, octocat } = setup;
    await reported(setup, 'b1', [changed('a', '2')]);
    await quarantineStory(deps, octocat, 'b1-a', { reason: 'Flaky', allVariants: false });
    expect(await told(setup)).toEqual([]);

    await releaseStory(deps, octocat, 'b1-a');
    expect(await told(setup)).toEqual([]);
  });
});

describe('the news of a denial', () => {
  it('says why somebody denied, and says a repeated approval once', async () => {
    const setup = await notifiedProject('deny');
    const { deps, project, octocat, hubot } = setup;
    await reported(setup, 'b1', [changed('a', '2')]);
    await told(setup);

    // A reason is a comment, so only a server with that feature takes one.
    const config = { ...deps.config, features: { ...deps.config.features, comments: true } };
    await reviewSnapshot({ ...deps, config }, octocat, 'b1-a', 'deny', 'The shadow is gone');
    expect(await deliver(deps, project.id)).toMatchObject([
      {
        data: {
          outcome: 'denied',
          by: 'octocat',
          reason: 'The shadow is gone',
          stories: [{ title: 'Stories/Example' }],
        },
      },
    ]);

    await approveAll(deps, hubot, 'b1');
    await reviewSnapshots(deps, hubot, 'b1', { decision: 'undo', snapshotIds: ['b1-a'] });
    await reviewSnapshot(deps, hubot, 'b1-a', 'approve');
    expect(await told(setup)).toEqual(['#1 build.reviewed approved']);
  });

  it('stays silent about a denial that was taken back before anybody heard of it', async () => {
    const setup = await notifiedProject('taken-back');
    const { deps, octocat } = setup;
    await reported(setup, 'b1', [changed('a', '2')]);
    await told(setup);

    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');
    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect((await told(setup)).filter((message) => message.includes('denied'))).toEqual([]);
  });
});

describe('a denial that waits to be sent', () => {
  it('names only what is still denied', async () => {
    const setup = await notifiedProject('still-denied');
    const { deps, project, octocat, hubot } = setup;
    const [a, b] = [changed('a', '2'), changed('b', '3')];
    await reported(setup, 'b1', [a, { ...b, title: 'Stories/Other' }]);
    await told(setup);

    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');
    await reviewSnapshot(deps, hubot, 'b1-b', 'deny');
    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect(await deliver(deps, project.id)).toMatchObject([
      { data: { outcome: 'denied', by: 'hubot', stories: [{ title: 'Stories/Other' }] } },
    ]);
    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');
    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');
    expect(await told(setup)).toEqual([]);
  });
});

describe('the news of a run that did not finish', () => {
  it('is a failure, until its results come after all', async () => {
    const setup = await notifiedProject('gave-up');
    const { deps, project } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    const build = await deps.builds.findAnyById('b1');
    if (build === null) throw new Error('no build');

    await announceUnfinished(deps, project, { ...build, status: 'failed' });
    expect(await told(setup)).toEqual(['#1 build.failed unfinished']);
    await announceResults(deps, project, build);
    expect(await told(setup)).toEqual(['#1 build.needs_review']);
  });
});

describe('the news of a comment', () => {
  it('names who wrote it and links to its snapshot, for a reply too', async () => {
    const setup = await notifiedProject('comments');
    const { deps, project, octocat, hubot } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);

    const { thread } = await addComment(deps, octocat, 'b1-a', 'Is this meant?');
    await replyToThread(deps, hubot, thread.id, 'Yes');

    const url = 'https://targus.test/builds/b1/snapshots/b1-a?comments=open';
    const comments = (await deliver(deps, project.id)).map(({ data }) => data);
    expect(comments).toMatchObject([
      { comment: { url, author: 'octocat', body: 'Is this meant?' }, storyCount: 1 },
      { comment: { url, author: 'hubot', body: 'Yes' } },
    ]);
  });

  it('goes only to the webhooks that ask for comments', async () => {
    const setup = await notifiedProject('only-some');
    const { deps, project, octocat } = setup;
    await addWebhook(setup, { url: 'https://quiet.example.com/', events: ['build.failed'] });
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);

    await addComment(deps, octocat, 'b1-a', 'Hello');
    await deliver(deps, project.id);

    expect(deps.webhookSender.messages.map(({ url }) => url)).toEqual([
      'https://hook.example.com/targus',
    ]);
  });
});
