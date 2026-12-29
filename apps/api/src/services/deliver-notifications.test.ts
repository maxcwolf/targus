import { describe, expect, it, vi } from 'vitest';

import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import {
  addWebhook,
  deliver,
  inShort,
  notifiedProject,
  slackUrl,
} from '../../test/support/webhooks.ts';
import { signatureHeaders } from '../lib/webhook-signature.ts';
import { announceResults } from './announce.ts';
import { deliverDueNotifications, deliverProjectNotifications } from './deliver-notifications.ts';
import { reviewSnapshot } from './review.service.ts';

type Setup = Awaited<ReturnType<typeof reviewedProject>>;

const minute = 60_000;

/** Build `id` came in with story `a` changed to image `to`. */
async function reported({ deps, project }: Setup, id: string, to = '2'): Promise<void> {
  await reviewableBuild(deps, project, id, [changed('a', to)]);
  const build = await deps.builds.findAnyById(id);
  if (build !== null) await announceResults(deps, project, build);
}

const lastDelivery = ({ deps }: Setup) =>
  deps.webhooks.all.map(({ lastStatus, lastAttemptAt }) => [lastStatus, lastAttemptAt?.getTime()]);

describe('sending a message', () => {
  it('signs a generic webhook the way Standard Webhooks says, and notes that it arrived', async () => {
    const setup = await notifiedProject('signed');
    const { deps, project } = setup;
    await reported(setup, 'b1');

    expect(await deliverProjectNotifications(deps, project.id)).toBe(1);

    const [message] = deps.webhookSender.messages;
    const [row] = deps.notifications.rows;
    const secret = deps.webhooks.all[0]?.secret ?? '';
    const at = deps.clock.now();
    const signed = { id: `msg_${row?.id ?? ''}_1`, at, body: message?.body ?? '' };
    expect(message?.headers).toEqual(await signatureHeaders(secret, signed));
    expect(lastDelivery(setup)).toEqual([['ok', at.getTime()]]);
  });

  it('writes Slack a message of its own, without a signature', async () => {
    const setup = await reviewedProject('slack');
    await addWebhook(setup, { kind: 'slack', url: slackUrl, secret: null });
    await reported(setup, 'b1');

    await deliverProjectNotifications(setup.deps, setup.project.id);

    const [message] = setup.deps.webhookSender.messages;
    expect(message).toMatchObject({ kind: 'slack', url: slackUrl, headers: {} });
    expect(JSON.parse(message?.body ?? '')).toHaveProperty('text');
  });

  it('sends nothing to a removed webhook, for a deleted project or to an address no longer allowed', async () => {
    const setup = await notifiedProject('gone');
    const { deps, project } = setup;
    await addWebhook(setup, { url: 'https://localhost/' });
    await reported(setup, 'b1');
    deps.webhooks.all.splice(0, 1);

    await deliverProjectNotifications(deps, project.id);
    expect(deps.webhookSender.messages).toEqual([]);
    expect(lastDelivery(setup)).toEqual([['bad_url', deps.clock.now().getTime()]]);

    await reported(setup, 'b2', '3');
    deps.projects.findById = () => Promise.resolve(null);
    await deliverDueNotifications(deps);
    expect(deps.webhookSender.messages).toEqual([]);
    expect(deps.notifications.rows.map(({ dueAt }) => dueAt)).toEqual([null, null]);
  });
});

describe('a message that does not arrive', () => {
  it('is tried again after 1 and 10 minutes, 1 hour and 3 hours, under one id', async () => {
    const setup = await notifiedProject('retries');
    const { deps } = setup;
    deps.webhookSender.failWith.push('timeout', 'http_500', 'network', 'http_429', 'timeout');
    await reported(setup, 'b1');

    await deliverDueNotifications(deps);
    for (const [index, minutes] of [1, 10, 60, 180].entries()) {
      deps.clock.advance(minutes * minute - 1);
      expect(await deliverDueNotifications(deps)).toBe(0);
      deps.clock.advance(1);
      expect(await deliverDueNotifications(deps)).toBe(1);
      expect(deps.webhookSender.messages).toHaveLength(index + 2);
    }

    deps.clock.advance(1000 * minute);
    expect(await deliverDueNotifications(deps)).toBe(0);
    const ids = deps.webhookSender.messages.map(({ headers }) => headers['webhook-id']);
    expect(new Set(ids).size).toBe(1);
  });

  it('is given up at once when the receiver refuses it', async () => {
    const setup = await notifiedProject('refused');
    setup.deps.webhookSender.failWith.push('http_404');
    await reported(setup, 'b1');

    await deliverDueNotifications(setup.deps);
    setup.deps.clock.advance(1000 * minute);

    expect(await deliverDueNotifications(setup.deps)).toBe(0);
    expect(lastDelivery(setup)[0]?.[0]).toBe('http_404');
  });

  it('does not keep the others from arriving, even when the server fails on it', async () => {
    const setup = await notifiedProject('others');
    const { deps, project } = setup;
    await addWebhook(setup);
    const note = vi.spyOn(deps.webhooks, 'noteDelivery');
    note.mockRejectedValueOnce(new Error('no room'));
    await reported(setup, 'b1');

    await deliverProjectNotifications(deps, project.id);

    expect(deps.webhookSender.messages).toHaveLength(2);
    expect(deps.log.warnings).toMatchObject([{ event: 'notification_delivery_failed' }]);
  });
});

describe('a request that sends', () => {
  it('also sends what changed while it did', async () => {
    const setup = await notifiedProject('meanwhile');
    const { deps, project, octocat } = setup;
    await reported(setup, 'b1');
    const send = deps.webhookSender.send.bind(deps.webhookSender);
    vi.spyOn(deps.webhookSender, 'send').mockImplementationOnce(async (message) => {
      await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
      return send(message);
    });

    expect((await deliver(deps, project.id)).map(inShort)).toEqual([
      '#1 build.needs_review',
      '#1 build.reviewed approved',
    ]);
  });

  it('starts nothing new once it has taken 15 seconds, and leaves the rest to the timer', async () => {
    const setup = await notifiedProject('slow');
    const { deps, project, octocat } = setup;
    await reported(setup, 'b1');
    vi.spyOn(deps.webhookSender, 'send').mockImplementationOnce(async () => {
      deps.clock.advance(15_001);
      await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
      return null;
    });

    expect(await deliverProjectNotifications(deps, project.id)).toBe(1);
    expect(await deliverDueNotifications(deps)).toBe(1);
  });
});
