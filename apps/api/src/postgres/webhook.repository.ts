import { and, asc, eq, inArray } from 'drizzle-orm';

import {
  parseWebhookEvents,
  type NewWebhook,
  type WebhookRecord,
  type WebhookRepository,
} from '../ports/webhook-repository.ts';
import type { PostgresDatabase } from './database.ts';
import { byteOrder } from './database.ts';
import { notifications, projects, projectWebhooks, users } from './schema.ts';

function selectWebhooks(db: PostgresDatabase) {
  return db
    .select({ webhook: projectWebhooks, login: users.login })
    .from(projectWebhooks)
    .innerJoin(users, eq(users.id, projectWebhooks.createdBy));
}

interface Row {
  readonly webhook: typeof projectWebhooks.$inferSelect;
  readonly login: string;
}

function toRecord({ webhook, login }: Row): WebhookRecord {
  const { id, projectId, kind, name, url, secret, createdAt, lastStatus, lastAttemptAt } = webhook;
  const events = parseWebhookEvents(webhook.events);
  return {
    id,
    projectId,
    kind,
    name,
    url,
    secret,
    events,
    createdBy: login,
    createdAt,
    lastStatus,
    lastAttemptAt,
  };
}

const isWebhook = (projectId: string, id: string) =>
  and(eq(projectWebhooks.projectId, projectId), eq(projectWebhooks.id, id));

/** The lock on the project makes one that is added at the same time wait, and then count this one. */
function create(
  db: PostgresDatabase,
  { events, ...webhook }: NewWebhook,
  most: number,
): Promise<boolean> {
  const { projectId } = webhook;
  return db.transaction(async (tx) => {
    await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId))
      .for('update');
    const count = await tx.$count(projectWebhooks, eq(projectWebhooks.projectId, projectId));
    if (count >= most) return false;
    await tx.insert(projectWebhooks).values({ ...webhook, events: JSON.stringify(events) });
    return true;
  });
}

/** Postgres adapter for `project_webhooks`. */
export function createPostgresWebhookRepository(db: PostgresDatabase): WebhookRepository {
  return {
    async list(projectId) {
      const rows = await selectWebhooks(db)
        .where(eq(projectWebhooks.projectId, projectId))
        .orderBy(asc(projectWebhooks.createdAt), byteOrder(projectWebhooks.id));
      return rows.map(toRecord);
    },
    listChannels: async (projectId) =>
      db
        .select({ id: projectWebhooks.id, kind: projectWebhooks.kind })
        .from(projectWebhooks)
        .where(eq(projectWebhooks.projectId, projectId)),
    async find(projectId, id) {
      const [row] = await selectWebhooks(db).where(isWebhook(projectId, id));
      return row === undefined ? null : toRecord(row);
    },
    create: (webhook, most) => create(db, webhook, most),
    async update(projectId, id, { name, events }) {
      await db
        .update(projectWebhooks)
        .set({ name, events: events && JSON.stringify(events) })
        .where(isWebhook(projectId, id));
    },
    async remove(projectId, id) {
      const isThe = isWebhook(projectId, id);
      // Not simply `id`, which somebody typed: the comments on pull requests are a channel too.
      const channel = db.select({ id: projectWebhooks.id }).from(projectWebhooks).where(isThe);
      const told = and(
        eq(notifications.projectId, projectId),
        inArray(notifications.channel, channel),
      );
      const removed = await db.transaction(async (tx) => {
        await tx.delete(notifications).where(told);
        return tx.delete(projectWebhooks).where(isThe).returning({ id: projectWebhooks.id });
      });
      return removed.length > 0;
    },
    async noteDelivery(id, lastStatus, lastAttemptAt) {
      await db
        .update(projectWebhooks)
        .set({ lastStatus, lastAttemptAt })
        .where(eq(projectWebhooks.id, id));
    },
  };
}
