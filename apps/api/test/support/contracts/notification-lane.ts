import type { NotificationEvent } from '@targus/core';

import type {
  DueNotification,
  NotificationRepository,
  SubjectState,
} from '../../../src/ports/notification-repository.ts';

// What the contract suites of `NotificationRepository` share: a line of builds told to a webhook.

export interface NotificationHarness {
  readonly repository: NotificationRepository;
  readonly seedProject: (key: string) => Promise<string>;
}

export type Harness = () => NotificationHarness;

const start = Date.UTC(2026, 0, 1);
export const second = (seconds: number): Date => new Date(start + seconds * 1000);

/** A message that says which state it is of. */
export const eventOf = (label: string): NotificationEvent => ({
  type: 'webhook.test',
  timestamp: second(0).toISOString(),
  data: { project: { id: 'p', name: label, repo: 'example-org/app' }, events: ['build.failed'] },
});

const labelOf = ({ event }: DueNotification): string | null =>
  event?.type === 'webhook.test' ? event.data.project.name : null;

/** One line of builds of a project, told to one webhook, and the messages that were sent. */
export async function lane({ repository, seedProject }: NotificationHarness, key: string) {
  const projectId = await seedProject(key);
  const sent: (string | null)[] = [];
  let now = 0;
  let ids = 0;
  const news = (buildNumber: number, buildVersion: number, state: string, say: boolean) => {
    const event = say ? eventOf(`#${String(buildNumber)} ${state}`) : null;
    const subject = '["pr",41,"ios",""]';
    return { projectId, subject, buildNumber, buildVersion, state, event } satisfies SubjectState;
  };
  const claim = () =>
    repository.claimDue({ projectId, at: second(now), until: second(now + 60), limit: 10 });
  return {
    projectId,
    sent,
    claim,
    wait(seconds: number) {
      now += seconds;
    },
    record(build: number, state: string, options: { version?: number; say?: boolean } = {}) {
      ids += 1;
      const row = { id: `n-${key}-${String(ids)}`, channel: `w-${key}` };
      const { version = 0, say = true } = options;
      return repository.record(news(build, version, state, say), [row], second(now));
    },
    settle: (build: number, version: number, state: string) =>
      repository.settle(news(build, version, state, true), second(now)),
    async deliver(options: { ok?: boolean; during?: () => Promise<void> } = {}) {
      for (const message of await claim()) {
        await options.during?.();
        const isSent = options.ok ?? true;
        if (isSent) sent.push(labelOf(message));
        const retryAt = isSent ? null : second(now + 60);
        await repository.finish({ id: message.id, rev: message.rev, retryAt });
      }
    },
  };
}
