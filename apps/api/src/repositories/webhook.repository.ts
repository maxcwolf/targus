import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';

import { notifications, projectWebhooks, users } from '../db/schema.ts';
import {
  parseWebhookEvents,
  type NewWebhook,
  type WebhookRecord,
  type WebhookRepository,
} from '../ports/webhook-repository.ts';

function selectWebhooks(db: DrizzleD1Database) {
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

/** One statement, so that of several added at once each counts the ones before it. */
async function create(
  db: DrizzleD1Database,
  { events, ...webhook }: NewWebhook,
  most: number,
): Promise<boolean> {
  const row = { ...webhook, events: JSON.stringify(events) };
  const fields = Object.keys(row) as (keyof typeof row)[];
  const names = fields.map((field) => sql.identifier(projectWebhooks[field].name));
  const values = fields.map((field) => sql.param(row[field], projectWebhooks[field]));
  const stored = sql`SELECT count(*) FROM ${projectWebhooks} WHERE ${projectWebhooks.projectId} = ${webhook.projectId}`;
  const created = await db.all(
    sql`INSERT INTO ${projectWebhooks} (${sql.join(names, sql`, `)}) SELECT ${sql.join(values, sql`, `)} WHERE (${stored}) < ${most} RETURNING id`,
  );
  return created.length === 1;
}

/** D1 adapter for `project_webhooks`. */
export function createWebhookRepository(database: D1Database): WebhookRepository {
  const db = drizzle(database);
  return {
    async list(projectId) {
      const rows = await selectWebhooks(db)
        .where(eq(projectWebhooks.projectId, projectId))
        .orderBy(asc(projectWebhooks.createdAt), asc(projectWebhooks.id));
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
      const [, removed] = await db.batch([
        db.delete(notifications).where(told),
        db.delete(projectWebhooks).where(isThe).returning({ id: projectWebhooks.id }),
      ]);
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
