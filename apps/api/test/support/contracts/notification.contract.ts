import { describe, expect, it } from 'vitest';

import { maxAttempts } from '../../../src/ports/notification-repository.ts';
import { lane, second, type Harness } from './notification-lane.ts';
import { describeNotificationQueue } from './notification-queue.contract.ts';

function describeRepeats(name: string, harness: Harness): void {
  describe(`${name}: a message is sent once`, () => {
    it('however often the same results arrive', async () => {
      const told = await lane(harness(), 'nt-again');
      await told.record(10, 'needs_review:a');
      await told.record(10, 'needs_review:a');
      await told.deliver();
      await told.deliver();

      expect(told.sent).toEqual(['#10 needs_review:a']);
    });

    it('for later builds with the same changes, until something else happens', async () => {
      const told = await lane(harness(), 'nt-push');
      await told.record(10, 'needs_review:a');
      await told.deliver();
      await told.record(11, 'needs_review:a');
      await told.deliver();
      await told.record(12, 'passed', { say: false });
      await told.deliver();
      expect(told.sent).toHaveLength(1);

      await told.record(13, 'needs_review:a');
      await told.deliver();
      expect(told.sent).toEqual(['#10 needs_review:a', '#13 needs_review:a']);
    });

    it('and never for an older build, or results recorded after their review', async () => {
      const told = await lane(harness(), 'nt-old');
      await told.record(11, 'approved', { version: 1 });
      await told.deliver();
      await told.record(10, 'denied', { version: 3 });
      await told.record(11, 'needs_review:a');
      await told.record(11, 'approved', { version: 1 });
      await told.deliver();

      expect(told.sent).toEqual(['#11 approved']);
    });

    it('for a run that did not finish, whose results still count when they come', async () => {
      const told = await lane(harness(), 'nt-late');
      await told.record(1, 'failed:unfinished', { version: -1 });
      await told.deliver();
      await told.record(1, 'needs_review:a');
      await told.deliver();

      expect(told.sent).toEqual(['#1 failed:unfinished', '#1 needs_review:a']);
    });
  });
}

function describeSettling(name: string, harness: Harness): void {
  describe(`${name} settle`, () => {
    it('stays silent about a push with what a partial approval left', async () => {
      const told = await lane(harness(), 'nt-partial');
      await told.record(1, 'needs_review:ab');
      await told.deliver();
      await told.settle(1, 1, 'needs_review:b');
      await told.deliver();
      await told.record(2, 'needs_review:b');
      await told.deliver();

      expect(told.sent).toEqual(['#1 needs_review:ab']);
    });

    it('says once that a build was approved, undone and approved again', async () => {
      const told = await lane(harness(), 'nt-undo');
      await told.record(1, 'approved', { version: 1 });
      await told.deliver();
      await told.settle(1, 2, 'needs_review:a');
      await told.record(1, 'approved', { version: 3 });
      await told.deliver();

      expect(told.sent).toEqual(['#1 approved']);
    });

    it('leaves an older version, another subject and the comment alone', async () => {
      const { repository, seedProject } = harness();
      const told = await lane({ repository, seedProject }, 'nt-alone');
      const comment = {
        id: 'n-alone-pr',
        projectId: told.projectId,
        subject: '["pr",41,"ios",""]',
      };
      await repository.touchPullRequest(comment, second(0));
      await told.record(2, 'needs_review:a', { version: 4 });
      await told.settle(2, 4, 'needs_review:b');
      await told.settle(1, 9, 'needs_review:b');

      const due = await told.claim();
      expect(due.map(({ channel, state }) => [channel, state]).sort()).toEqual([
        ['pr', ''],
        ['w-nt-alone', 'needs_review:a'],
      ]);
    });
  });
}

/** What happens to a message that was not sent before the next news came. */
function describeUnsent(name: string, harness: Harness): void {
  describe(`${name}: what was not sent`, () => {
    it('takes back a denial nobody has been told of', async () => {
      const told = await lane(harness(), 'nt-unsent');
      await told.record(1, 'denied', { version: 1 });
      await told.deliver({ ok: false });
      await told.settle(1, 2, 'needs_review:a');
      told.wait(61);
      await told.deliver();

      expect(told.sent).toEqual(['#1 needs_review:a']);
    });

    it('takes back an approval the channel was not told of, so that the next one is told', async () => {
      const told = await lane(harness(), 'nt-held');
      await told.record(1, 'approved', { version: 1, say: false });
      await told.settle(1, 2, 'needs_review:a');
      await told.deliver();
      expect(told.sent).toEqual([]);

      await told.record(1, 'approved', { version: 3 });
      await told.deliver();
      expect(told.sent).toEqual(['#1 approved']);
    });

    it('still tells of an approval when the next build passes because of it', async () => {
      const told = await lane(harness(), 'nt-thanks');
      await told.record(1, 'approved', { version: 1 });
      await told.deliver({ ok: false });
      await told.record(2, 'passed', { say: false });
      told.wait(61);
      await told.deliver();
      await told.record(1, 'denied', { version: 5 });
      await told.record(3, 'passed', { say: false });
      await told.deliver();

      expect(told.sent).toEqual(['#1 approved']);
    });

    it.each(['needs_review:a', 'denied', 'failed:x'])(
      'does not tell of %s any more once a later build passes',
      async (state) => {
        const told = await lane(harness(), `nt-over-${state.replace(':', '-')}`);
        await told.record(1, state);
        await told.deliver({ ok: false });
        await told.record(2, 'passed', { say: false });
        told.wait(61);
        await told.deliver();

        expect(told.sent).toEqual([]);
      },
    );
  });
}

function describeRetries(name: string, harness: Harness): void {
  describe(`${name} retries`, () => {
    it('keeps the time of the next try, and then sends the newest build', async () => {
      const told = await lane(harness(), 'nt-retry');
      await told.record(14, 'needs_review:b');
      await told.deliver({ ok: false });
      await told.record(15, 'needs_review:b');
      await told.deliver();
      expect(told.sent).toEqual([]);

      told.wait(61);
      await told.deliver();
      expect(told.sent).toEqual(['#15 needs_review:b']);
    });

    it('sends what changed while the last message was on its way', async () => {
      const told = await lane(harness(), 'nt-during');
      await told.record(16, 'needs_review:c');
      await told.deliver({ during: () => told.record(16, 'approved', { version: 1 }) });
      await told.deliver();

      expect(told.sent).toEqual(['#16 needs_review:c', '#16 approved']);
    });

    it('hands a message to one of two who ask at once, and to the next when that one dies', async () => {
      const told = await lane(harness(), 'nt-lease');
      await told.record(17, 'needs_review:d');
      const claims = await Promise.all([told.claim(), told.claim()]);
      expect(claims.flat()).toHaveLength(1);

      told.wait(59);
      expect(await told.claim()).toEqual([]);
      told.wait(1);
      expect(await told.claim()).toMatchObject([{ attempts: 2, rev: 1 }]);
    });

    it('gives up on a message that is never finished, and starts afresh with the next', async () => {
      const told = await lane(harness(), 'nt-poison');
      await told.record(1, 'failed:x');
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        expect(await told.claim()).toHaveLength(1);
        told.wait(61);
      }
      expect(await told.claim()).toEqual([]);

      await told.record(2, 'needs_review:a');
      expect(await told.claim()).toMatchObject([{ attempts: 1, state: 'needs_review:a' }]);
    });
  });
}

/** Run against every implementation of `NotificationRepository`. */
export function describeNotificationContract(name: string, harness: Harness): void {
  describeRepeats(name, harness);
  describeSettling(name, harness);
  describeUnsent(name, harness);
  describeRetries(name, harness);
  describeNotificationQueue(name, harness);
}
