import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';

import { notifications } from '../db/schema.ts';
import {
  parseNotificationEvent,
  maxAttempts,
  pullRequestChannel,
  type ClaimRequest,
  type DueNotification,
  type NotificationRepository,
  type SubjectState,
} from '../ports/notification-repository.ts';

// The Postgres adapter has the same statements; one contract suite holds both to the same answers.

const { attempts, buildNumber, buildVersion, dueAt, event, leasedUntil, rev, state, updatedAt } =
  notifications;

/** The value the insert would have written, in its `ON CONFLICT` branch. */
const inserted = (column: { readonly name: string }): SQL =>
  sql`excluded.${sql.identifier(column.name)}`;

/** An approval that is still to be sent, and a later build that passes thanks to it. */
const keepsApproval = sql`(${state} = 'approved' AND ${dueAt} IS NOT NULL AND ${inserted(state)} = 'passed')`;

/** Keeps `column` when the subject is told the state it has, and else makes it `value`. */
const whenNew = (column: typeof dueAt | typeof attempts | typeof rev, value: SQL): SQL =>
  sql`CASE WHEN ${state} = ${inserted(state)} OR ${keepsApproval} THEN ${column} ELSE ${value} END`;

/** Makes `column` what the news says, but for an approval that is kept. */
const unlessKept = (column: typeof state | typeof event): SQL =>
  sql`CASE WHEN ${keepsApproval} THEN ${column} ELSE ${inserted(column)} END`;

const isWaitingForReview = sql`${state} LIKE 'needs_review:%'`;

/** Approved, but the channel was not told, since other builds of the commit still waited. */
const isHeldBack = sql`(${state} = 'approved' AND ${event} IS NULL)`;

/** Due, not on its way, and not tried too often. */
function isFree(at: Date): SQL | undefined {
  return and(
    lte(dueAt, at),
    or(isNull(leasedUntil), lte(leasedUntil, at)),
    lt(attempts, maxAttempts),
  );
}

function toDue(row: typeof notifications.$inferSelect): DueNotification {
  const { id, projectId, subject, channel, remoteId } = row;
  return {
    id,
    projectId,
    subject,
    channel,
    state: row.state,
    event: parseNotificationEvent(row.event),
    remoteId,
    rev: row.rev,
    attempts: row.attempts,
  };
}

/** Give the subject its state on each channel, unless the row there is of something later. */
async function record(
  db: DrizzleD1Database,
  { event: message, ...news }: SubjectState,
  rows: readonly { readonly id: string; readonly channel: string }[],
  at: Date,
): Promise<void> {
  const row = {
    ...news,
    event: message === null ? null : JSON.stringify(message),
    dueAt: message === null ? null : at,
    updatedAt: at,
  };
  await db
    .insert(notifications)
    .values(rows.map((channel) => ({ ...row, ...channel })))
    .onConflictDoUpdate({
      target: [notifications.projectId, notifications.subject, notifications.channel],
      set: {
        rev: whenNew(rev, sql`${rev} + 1`),
        dueAt: whenNew(dueAt, inserted(dueAt)),
        attempts: whenNew(attempts, sql`0`),
        state: unlessKept(state),
        event: unlessKept(event),
        buildNumber: inserted(buildNumber),
        buildVersion: inserted(buildVersion),
        updatedAt: inserted(updatedAt),
      },
      setWhere: sql`(${buildNumber}, ${buildVersion}) < (${inserted(buildNumber)}, ${inserted(buildVersion)})`,
    });
}

/** Give the rows that wait, or have not been told, another state. Nothing becomes due by it. */
async function settle(db: DrizzleD1Database, news: SubjectState, at: Date): Promise<void> {
  await db
    .update(notifications)
    .set({
      state: news.state,
      event: JSON.stringify(news.event),
      buildNumber: news.buildNumber,
      buildVersion: news.buildVersion,
      rev: sql`CASE WHEN ${isWaitingForReview} THEN ${rev} ELSE ${rev} + 1 END`,
      updatedAt: at,
    })
    .where(
      and(
        eq(notifications.projectId, news.projectId),
        eq(notifications.subject, news.subject),
        ne(notifications.channel, pullRequestChannel),
        sql`(${buildNumber}, ${buildVersion}) < (${news.buildNumber}, ${news.buildVersion})`,
        or(isWaitingForReview, isNotNull(dueAt), isHeldBack),
      ),
    );
}

/**
 * Take on what is due. The condition is repeated outside: a claim that waited for another's lock
 * looks only at that one again.
 */
function claim(db: DrizzleD1Database, { projectId, at, until, limit }: ClaimRequest) {
  const due = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(projectId === undefined ? undefined : eq(notifications.projectId, projectId), isFree(at)),
    )
    .orderBy(asc(dueAt))
    .limit(limit);
  return db
    .update(notifications)
    .set({ leasedUntil: until, attempts: sql`${attempts} + 1` })
    .where(and(inArray(notifications.id, due), isFree(at)))
    .returning();
}

/** D1 adapter for `notifications`. */
export function createNotificationRepository(database: D1Database): NotificationRepository {
  const db = drizzle(database);
  return {
    record: (news, rows, at) => record(db, news, rows, at),
    settle: (news, at) => settle(db, news, at),
    async touchPullRequest(row, at) {
      await db
        .insert(notifications)
        .values({ ...row, channel: pullRequestChannel, state: '', dueAt: at, updatedAt: at })
        .onConflictDoUpdate({
          target: [notifications.projectId, notifications.subject, notifications.channel],
          set: { rev: sql`${rev} + 1`, dueAt: at, attempts: 0, updatedAt: at },
        });
    },
    claimDue: async (request) => (await claim(db, request)).map(toDue),
    async finish({ id, rev: sent, retryAt, comment }) {
      await db
        .update(notifications)
        .set({
          leasedUntil: null,
          dueAt: sql`CASE WHEN ${rev} = ${sent} THEN ${sql.param(retryAt, dueAt)} ELSE ${dueAt} END`,
          ...comment,
        })
        .where(eq(notifications.id, id));
    },
    async prune(before) {
      const forgotten = await db
        .delete(notifications)
        .where(lt(updatedAt, before))
        .returning({ id: notifications.id });
      return forgotten.length;
    },
  };
}
