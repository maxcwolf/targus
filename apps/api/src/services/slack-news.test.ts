import { NotificationEvent, type NewBuild } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { sha } from '../../test/support/fixtures.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { addWebhook, inShort, hookUrl, slackUrl } from '../../test/support/webhooks.ts';
import type { SnapshotRecord } from '../ports/build-repository.ts';
import { announceResults } from './announce.ts';
import { deliverProjectNotifications } from './deliver-notifications.ts';
import { approveAll, reviewSnapshot } from './review.service.ts';

const commit = { sha: sha('c') };
const [ios, ipad, dark, web] = [
  { ...commit },
  { ...commit, target: 'ipad' },
  { ...commit, target: 'dark' },
  { ...commit, platform: 'web' },
] as const;

/** A project that tells a Slack channel, and a server, of its builds. */
async function team(key: string) {
  const setup = await reviewedProject(key);
  const { deps, project } = setup;
  await addWebhook(setup, { kind: 'slack', url: slackUrl, secret: null });
  await addWebhook(setup);
  return {
    ...setup,
    /** A build whose results have come. */
    report: async (
      id: string,
      stories: readonly Partial<SnapshotRecord>[],
      build: Partial<NewBuild>,
    ) => {
      await reviewableBuild(deps, project, id, stories, { baselineBuildId: 'b0', ...build });
      const stored = await deps.builds.findAnyById(id);
      if (stored !== null) await announceResults(deps, project, stored);
    },
    /** The first lines of the Slack messages that went out by now, and the events of the server. */
    told: async () => {
      const before = deps.webhookSender.messages.length;
      await deliverProjectNotifications(deps, project.id);
      const sent = deps.webhookSender.messages.slice(before);
      const bodies = (url: string) =>
        sent
          .filter((message) => message.url === url)
          .map(({ body }) => JSON.parse(body) as unknown);
      return {
        slack: bodies(slackUrl).map((body) =>
          (body as { text: string }).text.split('\n')[0]?.replace(/^\*<[^|]*\|/, ''),
        ),
        server: bodies(hookUrl).map((body) => inShort(NotificationEvent.parse(body))),
      };
    },
  };
}

describe('what a Slack channel hears of a commit with several builds', () => {
  it('is one message for the same stories, and one for the approval of all of them', async () => {
    const { deps, octocat, report, told } = await team('sn-four');
    await report('b1', [changed('a', '2'), changed('b', '3')], ios);
    await report('b2', [changed('a', '4'), changed('b', '5')], ipad);
    await report('b3', [changed('a', '6')], dark);
    await report('b4', [changed('b', '7')], web);

    const arrived = await told();
    expect(arrived.slack).toEqual(['2 changes need review>* in App sn-four · iOS']);
    expect(arrived.server).toHaveLength(4);

    for (const id of ['b2', 'b1', 'b4']) await approveAll(deps, octocat, id);
    expect((await told()).slack).toEqual([]);
    await approveAll(deps, octocat, 'b3');
    expect(await told()).toEqual({
      slack: ['Changes approved by octocat>* in App sn-four'],
      server: ['#3 build.reviewed approved'],
    });
  });

  it('says what only one of them shows, and what comes with the next commit', async () => {
    const { report, told } = await team('sn-more');
    await report('b1', [changed('a', '2')], ios);
    await report('b2', [changed('a', '4'), changed('b', '5')], ipad);
    expect((await told()).slack).toEqual([
      '1 change needs review>* in App sn-more · iOS',
      '2 changes need review>* in App sn-more · iOS ipad',
    ]);

    await report('b3', [changed('a', '8')], { ...ipad, sha: sha('d') });
    expect((await told()).slack).toEqual(['1 change needs review>* in App sn-more · iOS ipad']);
  });
});

describe('a Slack channel, when builds of a commit differ', () => {
  it('is never left by two builds that come in at once each to the other', async () => {
    const { deps, project, report, told } = await team('sn-at-once');
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')], ios);
    await report('b2', [changed('a', '3')], ipad);
    const first = await deps.builds.findAnyById('b1');
    if (first !== null) await announceResults(deps, project, first);

    expect((await told()).slack).toEqual([
      expect.stringMatching(/need.? review>\* in App sn-at-once · iOS$/),
    ]);
  });

  it('names a story that fails to render once, and is told of its changes all the same', async () => {
    const { report, told } = await team('sn-failed');
    const broken = { storyId: 'a', state: 'error', imageHash: null } as const;
    await report('b1', [broken, changed('b', '2')], ios);
    await report('b2', [broken], ipad);
    await report('b3', [changed('b', '3')], web);

    expect((await told()).slack).toEqual([
      '1 snapshot failed to render>* in App sn-failed · iOS',
      '1 change needs review>* in App sn-failed · Web',
    ]);
  });
});

describe('what a Slack channel hears of reviews of several builds', () => {
  it('is every build that is denied, and no approval while one is', async () => {
    const { deps, octocat, report, told } = await team('sn-denied');
    await report('b1', [changed('a', '2')], ios);
    await report('b2', [changed('a', '3')], ipad);
    await told();

    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');
    await approveAll(deps, octocat, 'b2');
    expect((await told()).slack).toEqual(['octocat denied a change>* in App sn-denied · iOS']);

    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect((await told()).slack).toEqual(['Changes approved by octocat>* in App sn-denied']);
  });

  it('is the approval even after one that was not told was taken back', async () => {
    const { deps, octocat, report, told } = await team('sn-undo');
    await report('b1', [changed('a', '2')], ios);
    await report('b2', [changed('a', '3')], ipad);
    await told();

    await approveAll(deps, octocat, 'b1');
    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');
    await approveAll(deps, octocat, 'b2');
    expect((await told()).slack).toEqual([]);

    await approveAll(deps, octocat, 'b1');
    expect((await told()).slack).toEqual(['Changes approved by octocat>* in App sn-undo']);
  });
});

describe('two devices under one target', () => {
  it('keep their news apart, so that one that passes does not silence the other', async () => {
    const { deps, octocat, report, told } = await team('sn-devices');
    await report('b1', [changed('a', '2')], { ...ios, device: 'iPhone 17' });
    await report('b2', [{ storyId: 'a', state: 'unchanged' }], { ...ios, device: 'iPad' });

    expect((await told()).slack).toEqual(['1 change needs review>* in App sn-devices · iOS']);
    await approveAll(deps, octocat, 'b1');
    expect((await told()).server).toEqual(['#1 build.reviewed approved']);
  });
});
