import type { ProjectRepository } from '../../src/ports/project-repository.ts';
import {
  maxAttempts,
  pullRequestChannel,
  type DueNotification,
  type NotificationRepository,
  type SubjectState,
} from '../../src/ports/notification-repository.ts';
import type { UserRepository } from '../../src/ports/user-repository.ts';
import type {
  NewWebhook,
  WebhookRecord,
  WebhookRepository,
} from '../../src/ports/webhook-repository.ts';
import { compareText, foreignKeyViolation } from './d1-semantics.ts';

// The in-memory doubles of `notifications` and `project_webhooks`. They and the adapters run one
// contract suite (test/support/contracts/notification.contract.ts).

type StoredNotification = {
  -readonly [Field in keyof Omit<DueNotification, 'id'>]: DueNotification[Field];
} & {
  readonly id: string;
  buildNumber: number;
  buildVersion: number;
  dueAt: Date | null;
  leasedUntil: Date | null;
  updatedAt: Date;
};

export interface InMemoryNotifications extends NotificationRepository {
  readonly rows: StoredNotification[];
}

const isEarlier = (row: StoredNotification, news: SubjectState): boolean =>
  row.buildNumber < news.buildNumber ||
  (row.buildNumber === news.buildNumber && row.buildVersion < news.buildVersion);

const isWaitingForReview = ({ state }: StoredNotification): boolean =>
  state.startsWith('needs_review:');

const isFree = (row: StoredNotification, at: Date): boolean =>
  row.dueAt !== null &&
  row.dueAt <= at &&
  (row.leasedUntil === null || row.leasedUntil <= at) &&
  row.attempts < maxAttempts;

function recorded(row: StoredNotification, news: SubjectState, at: Date): void {
  if (!isEarlier(row, news)) return;
  const { state, event, buildNumber, buildVersion } = news;
  if (row.state === 'approved' && row.dueAt !== null && state === 'passed') {
    Object.assign(row, { buildNumber, buildVersion, updatedAt: at });
    return;
  }
  if (row.state !== state) {
    Object.assign(row, { rev: row.rev + 1, dueAt: event === null ? null : at, attempts: 0 });
  }
  Object.assign(row, { state, event, buildNumber, buildVersion, updatedAt: at });
}

function settled(row: StoredNotification, news: SubjectState, at: Date): void {
  const { state, event, buildNumber, buildVersion } = news;
  const isHeldBack = row.state === 'approved' && row.event === null;
  const isTold = !isWaitingForReview(row) && row.dueAt === null && !isHeldBack;
  if (row.channel === pullRequestChannel || isTold || !isEarlier(row, news)) return;
  const rev = isWaitingForReview(row) ? row.rev : row.rev + 1;
  Object.assign(row, { state, event, buildNumber, buildVersion, rev, updatedAt: at });
}

/** Handing out what is due, and taking back how it went. */
function queueOf(
  rows: readonly StoredNotification[],
): Pick<NotificationRepository, 'claimDue' | 'finish'> {
  return {
    claimDue({ projectId, at, until, limit }) {
      const due = rows
        .filter((row) => isFree(row, at) && (projectId ?? row.projectId) === row.projectId)
        .sort((a, b) => (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0))
        .slice(0, limit);
      return Promise.resolve(
        due.map((row) => {
          Object.assign(row, { leasedUntil: until, attempts: row.attempts + 1 });
          const { id, subject, channel, state, event, remoteId, rev, attempts } = row;
          const owner = { projectId: row.projectId };
          return { id, ...owner, subject, channel, state, event, remoteId, rev, attempts };
        }),
      );
    },
    finish({ id, rev, retryAt, comment }) {
      const row = rows.find((known) => known.id === id);
      if (row !== undefined) {
        const dueAt = row.rev === rev ? retryAt : row.dueAt;
        Object.assign(row, { leasedUntil: null, dueAt, ...comment });
      }
      return Promise.resolve();
    },
  };
}

export function createInMemoryNotifications(
  projects: Pick<ProjectRepository, 'findById'>,
): InMemoryNotifications {
  const rows: StoredNotification[] = [];
  const of = (projectId: string, subject: string) =>
    rows.filter((row) => row.projectId === projectId && row.subject === subject);
  const add = async (row: Omit<StoredNotification, 'rev' | 'attempts' | 'leasedUntil'>) => {
    if ((await projects.findById(row.projectId)) === null)
      await foreignKeyViolation('notifications');
    rows.push({ ...row, rev: 1, attempts: 0, leasedUntil: null });
  };
  return {
    rows,
    async record(news, channels, at) {
      for (const { id, channel } of channels) {
        const row = of(news.projectId, news.subject).find((known) => known.channel === channel);
        const dueAt = news.event === null ? null : at;
        if (row === undefined) {
          await add({ ...news, id, channel, dueAt, remoteId: null, updatedAt: at });
        } else recorded(row, news, at);
      }
    },
    settle(news, at) {
      for (const row of of(news.projectId, news.subject)) settled(row, news, at);
      return Promise.resolve();
    },
    async touchPullRequest({ id, projectId, subject }, at) {
      const row = of(projectId, subject).find(({ channel }) => channel === pullRequestChannel);
      if (row !== undefined) {
        Object.assign(row, { rev: row.rev + 1, dueAt: at, attempts: 0, updatedAt: at });
        return;
      }
      const first = { state: '', event: null, remoteId: null, buildNumber: 0, buildVersion: 0 };
      const channel = pullRequestChannel;
      await add({ id, projectId, subject, channel, ...first, dueAt: at, updatedAt: at });
    },
    ...queueOf(rows),
    prune(before) {
      const kept = rows.filter((row) => row.updatedAt >= before);
      const forgotten = rows.length - kept.length;
      rows.splice(0, rows.length, ...kept);
      return Promise.resolve(forgotten);
    },
  };
}

type StoredWebhook = NewWebhook & Pick<WebhookRecord, 'lastStatus' | 'lastAttemptAt'>;

export interface InMemoryWebhooks extends WebhookRepository {
  readonly all: StoredWebhook[];
}

function changesOf(
  all: readonly StoredWebhook[],
): Pick<WebhookRepository, 'update' | 'noteDelivery'> {
  return {
    update(projectId, id, { name, events }) {
      const webhook = all.find((known) => known.projectId === projectId && known.id === id);
      if (webhook !== undefined) {
        Object.assign(webhook, { name: name ?? webhook.name, events: events ?? webhook.events });
      }
      return Promise.resolve();
    },
    noteDelivery(id, lastStatus, lastAttemptAt) {
      const webhook = all.find((known) => known.id === id);
      if (webhook !== undefined) Object.assign(webhook, { lastStatus, lastAttemptAt });
      return Promise.resolve();
    },
  };
}

export function createInMemoryWebhooks({
  users,
  projects,
  notifications,
}: {
  readonly users: Pick<UserRepository, 'findById'>;
  readonly projects: Pick<ProjectRepository, 'findById'>;
  readonly notifications: InMemoryNotifications;
}): InMemoryWebhooks {
  const all: StoredWebhook[] = [];
  const own = (projectId: string) => all.filter((webhook) => webhook.projectId === projectId);
  const toRecord = async (webhook: StoredWebhook): Promise<WebhookRecord> => ({
    ...webhook,
    createdBy: (await users.findById(webhook.createdBy))?.login ?? '',
  });
  const list = (projectId: string) =>
    Promise.all(
      own(projectId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || compareText(a.id, b.id))
        .map(toRecord),
    );
  return {
    all,
    list,
    listChannels: (projectId) =>
      Promise.resolve(own(projectId).map(({ id, kind }) => ({ id, kind }))),
    find: async (projectId, id) =>
      (await list(projectId)).find((webhook) => webhook.id === id) ?? null,
    async create(webhook, most) {
      const parents = [users.findById(webhook.createdBy), projects.findById(webhook.projectId)];
      if ((await Promise.all(parents)).includes(null))
        await foreignKeyViolation('project_webhooks');
      if (own(webhook.projectId).length >= most) return false;
      all.push({ ...webhook, lastStatus: null, lastAttemptAt: null });
      return true;
    },
    ...changesOf(all),
    remove(projectId, id) {
      const index = all.findIndex((known) => known.projectId === projectId && known.id === id);
      if (index === -1) return Promise.resolve(false);
      all.splice(index, 1);
      const { rows } = notifications;
      const kept = rows.filter((row) => row.projectId !== projectId || row.channel !== id);
      rows.splice(0, rows.length, ...kept);
      return Promise.resolve(true);
    },
  };
}
