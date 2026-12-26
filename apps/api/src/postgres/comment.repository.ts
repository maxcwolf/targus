import { aliasedTable, and, asc, desc, eq, getTableColumns, isNull, lt, or } from 'drizzle-orm';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import {
  maxCarriedBuilds,
  type CommentRecord,
  type CommentRepository,
} from '../ports/comment-repository.ts';
import { isOnLine } from './baseline-queries.ts';
import { byteOrder, inJson, type PostgresDatabase } from './database.ts';
import { builds, comments, users } from './schema.ts';

const resolver = aliasedTable(users, 'resolver');

function selectComments(db: PostgresDatabase) {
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
  db: PostgresDatabase,
  threadIds: readonly string[],
): Promise<CommentRecord[]> {
  if (threadIds.length === 0) return [];
  const rows = await selectComments(db)
    .where(or(inJson(comments.id, threadIds), inJson(comments.parentId, threadIds)))
    .orderBy(asc(comments.createdAt), byteOrder(comments.id));
  return rows.map(toRecord);
}

/** The last builds before `build` of its line and scope. */
function earlierBuilds(db: PostgresDatabase, build: BuildRecord) {
  return db
    .select({ id: builds.id })
    .from(builds)
    .where(and(isOnLine(builds, build.projectId, build, build), lt(builds.number, build.number)))
    .orderBy(desc(builds.number))
    .limit(maxCarriedBuilds)
    .as('earlier');
}

/** The threads of a snapshot of `build`, and the open ones on its story in the builds before. */
async function threadsShownOn(
  db: PostgresDatabase,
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
    .innerJoin(
      comments,
      and(
        eq(comments.projectId, build.projectId),
        eq(comments.buildId, earlier.id),
        isNull(comments.resolvedAt),
      ),
    )
    .where(
      and(isNull(comments.parentId), eq(comments.storyId, storyId), eq(comments.variant, variant)),
    );
  const [onSnapshot, open] = await Promise.all([own, carried]);
  return [...onSnapshot, ...open].map((thread) => thread.id);
}

/** Postgres adapter for `comments`. */
export function createPostgresCommentRepository(db: PostgresDatabase): CommentRepository {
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
