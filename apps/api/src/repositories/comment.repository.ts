import {
  aliasedTable,
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';

import { builds, comments, snapshots, users } from '../db/schema.ts';
import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import {
  maxCarriedBuilds,
  type CommentRecord,
  type CommentRepository,
  type CountedThread,
} from '../ports/comment-repository.ts';
import { isOnLine } from './baseline-queries.ts';

const resolver = aliasedTable(users, 'resolver');
/** Beside a comment that opened a thread: how many answer it. */
const replyCount =
  sql`(SELECT count(*) FROM ${comments} AS reply WHERE reply.parent_id = comments.id)`.mapWith(
    Number,
  );

function selectComments(db: DrizzleD1Database) {
  return db
    .select({
      ...getTableColumns(comments),
      buildNumber: builds.number,
      login: users.login,
      avatarUrl: users.avatarUrl,
      resolverLogin: resolver.login,
    })
    .from(comments)
    .innerJoin(builds, eq(builds.id, comments.buildId))
    .innerJoin(users, eq(users.id, comments.authorId))
    .leftJoin(resolver, eq(resolver.id, comments.resolvedBy));
}

type Row = typeof comments.$inferSelect & {
  readonly buildNumber: number;
  readonly login: string;
  readonly avatarUrl: string;
  readonly resolverLogin: string | null;
};

function toRecord(row: Row): CommentRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    buildId: row.buildId,
    buildNumber: row.buildNumber,
    snapshotId: row.snapshotId,
    parentId: row.parentId,
    kind: row.kind,
    body: row.body,
    author: { id: row.authorId, login: row.login, avatarUrl: row.avatarUrl },
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt === null ? null : row.editedAt.toISOString(),
    resolvedAt: row.resolvedAt === null ? null : row.resolvedAt.toISOString(),
    resolvedBy: row.resolverLogin,
  };
}

/** The comments that opened the threads `threadIds`, and their replies. */
async function listThreads(
  db: DrizzleD1Database,
  threadIds: readonly string[],
): Promise<CommentRecord[]> {
  if (threadIds.length === 0) return [];
  const wanted = sql`(SELECT value FROM json_each(${JSON.stringify(threadIds)}))`;
  const rows = await selectComments(db)
    .where(or(sql`${comments.id} IN ${wanted}`, sql`${comments.parentId} IN ${wanted}`))
    .orderBy(asc(comments.createdAt), asc(comments.id));
  return rows.map(toRecord);
}

/** The last builds before `build` of its line and scope. */
function earlierBuilds(db: DrizzleD1Database, build: BuildRecord) {
  return db
    .select({ id: builds.id })
    .from(builds)
    .where(and(isOnLine(builds, build.projectId, build, build), lt(builds.number, build.number)))
    .orderBy(desc(builds.number))
    .limit(maxCarriedBuilds)
    .as('earlier');
}

/** Joins the threads that builds before `build` carry over to it. */
const isCarriedTo = (build: BuildRecord, earlier: ReturnType<typeof earlierBuilds>) =>
  and(
    eq(comments.projectId, build.projectId),
    eq(comments.buildId, earlier.id),
    isNull(comments.parentId),
    or(isNull(comments.resolvedAt), gte(comments.resolvedAt, new Date(build.createdAt))),
  );

/** The threads of a snapshot of `build`, and the ones on its story carried over to it. */
async function threadsShownOn(
  db: DrizzleD1Database,
  build: BuildRecord,
  { id, storyId, variant }: Pick<SnapshotRecord, 'id' | 'storyId' | 'variant'>,
): Promise<string[]> {
  const own = db
    .select({ id: comments.id })
    .from(comments)
    .where(and(eq(comments.snapshotId, id), isNull(comments.parentId)));
  const earlier = earlierBuilds(db, build);
  const carried = db
    .select({ id: comments.id })
    .from(earlier)
    .innerJoin(comments, isCarriedTo(build, earlier))
    .where(and(eq(comments.storyId, storyId), eq(comments.variant, variant)));
  const [onSnapshot, before] = await db.batch([own, carried]);
  return [...onSnapshot, ...before].map((thread) => thread.id);
}

/** As `threadsShownOn`, for every snapshot of `build`. */
async function countThreads(db: DrizzleD1Database, build: BuildRecord): Promise<CountedThread[]> {
  const counted = { replies: replyCount, resolvedAt: comments.resolvedAt };
  const own = db
    .select({ snapshotId: comments.snapshotId, ...counted })
    .from(comments)
    .where(
      and(
        eq(comments.projectId, build.projectId),
        eq(comments.buildId, build.id),
        isNull(comments.parentId),
      ),
    );
  const earlier = earlierBuilds(db, build);
  const carried = db
    .select({ snapshotId: snapshots.id, ...counted })
    .from(earlier)
    .innerJoin(comments, isCarriedTo(build, earlier))
    .innerJoin(
      snapshots,
      and(
        eq(snapshots.buildId, build.id),
        eq(snapshots.storyId, comments.storyId),
        eq(snapshots.variant, comments.variant),
      ),
    );
  const [onBuild, before] = await db.batch([own, carried]);
  return [...onBuild, ...before].map((thread) => ({
    snapshotId: thread.snapshotId,
    comments: thread.replies + 1,
    resolved: thread.resolvedAt !== null,
  }));
}

/** D1 adapter for `comments`. */
export function createCommentRepository(database: D1Database): CommentRepository {
  const db = drizzle(database);
  return {
    async create(comment) {
      await db.insert(comments).values(comment);
    },
    async findById(id) {
      const rows = await selectComments(db).where(eq(comments.id, id));
      return rows.map(toRecord)[0] ?? null;
    },
    listThread: (id) => listThreads(db, [id]),
    listForSnapshot: async (build, snapshot) =>
      listThreads(db, await threadsShownOn(db, build, snapshot)),
    countForBuild: (build) => countThreads(db, build),
    async edit(id, body, editedAt) {
      await db.update(comments).set({ body, editedAt }).where(eq(comments.id, id));
    },
    async setResolved(id, by) {
      await db
        .update(comments)
        .set({ resolvedAt: by?.at ?? null, resolvedBy: by?.userId ?? null })
        .where(eq(comments.id, id));
    },
  };
}
