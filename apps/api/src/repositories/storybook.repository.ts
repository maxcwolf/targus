import { aliasedTable, and, desc, eq, isNull, lt, not, sql } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';

import { projects, storybooks } from '../db/schema.ts';
import {
  decodeManifest,
  type StorybookRecord,
  type StorybookRepository,
  type StorybookSelector,
} from '../ports/storybook-repository.ts';

/** The columns of a `StorybookRecord`; `files` is left out, as it can be over a megabyte. */
const recordColumns = {
  id: storybooks.id,
  projectId: storybooks.projectId,
  sha: storybooks.sha,
  branch: storybooks.branch,
  prNumber: storybooks.prNumber,
  storybookVersion: storybooks.storybookVersion,
  status: storybooks.status,
  createdAt: storybooks.createdAt,
  readyAt: storybooks.readyAt,
};

const newer = aliasedTable(storybooks, 'newer');

/** Whether it is the newest `ready` Storybook of the default branch, as `findReady` finds it. */
const isNewestOfDefaultBranch = sql`(${storybooks.status} = 'ready' AND ${storybooks.branch} = (SELECT ${projects.defaultBranch} FROM ${projects} WHERE ${projects.id} = ${storybooks.projectId}) AND NOT EXISTS (SELECT 1 FROM ${storybooks} AS newer WHERE ${newer.projectId} = ${storybooks.projectId} AND ${newer.branch} = ${storybooks.branch} AND ${newer.status} = 'ready' AND (${newer.createdAt} > ${storybooks.createdAt} OR (${newer.createdAt} = ${storybooks.createdAt} AND ${newer.id} > ${storybooks.id}))))`;

async function findReady(
  db: DrizzleD1Database,
  projectId: string,
  selector: StorybookSelector,
): Promise<StorybookRecord | null> {
  const row = await db
    .select(recordColumns)
    .from(storybooks)
    .where(
      and(
        eq(storybooks.projectId, projectId),
        'sha' in selector
          ? eq(storybooks.sha, selector.sha)
          : eq(storybooks.branch, selector.branch),
        eq(storybooks.status, 'ready'),
      ),
    )
    .orderBy(desc(storybooks.createdAt), desc(storybooks.id))
    .limit(1)
    .get();
  return row ?? null;
}

async function deleteOlderThan(db: DrizzleD1Database, before: Date): Promise<string[]> {
  const deleted = await db
    .delete(storybooks)
    .where(and(lt(storybooks.createdAt, before), not(isNewestOfDefaultBranch)))
    .returning({ projectId: storybooks.projectId });
  return [...new Set(deleted.map((storybook) => storybook.projectId))];
}

/** What makes two publishes the same Storybook. */
const publishKey = [
  storybooks.projectId,
  storybooks.sha,
  storybooks.branch,
  storybooks.manifestHash,
];

/** D1 adapter for `storybooks`. */
export function createStorybookRepository(database: D1Database): StorybookRepository {
  const db = drizzle(database);
  return {
    async open({ manifest, ...storybook }) {
      const { prNumber, storybookVersion, createdAt } = storybook;
      return db
        .insert(storybooks)
        .values({ ...storybook, files: manifest, status: 'uploading' })
        .onConflictDoUpdate({
          target: publishKey,
          set: { prNumber, storybookVersion, createdAt },
        })
        .returning(recordColumns)
        .get();
    },
    async markReady(id, at) {
      await db
        .update(storybooks)
        .set({ status: 'ready', readyAt: at })
        .where(and(eq(storybooks.id, id), eq(storybooks.status, 'uploading')));
    },
    async findById(id) {
      const row = await db
        .select({ ...recordColumns, files: storybooks.files })
        .from(storybooks)
        .innerJoin(projects, eq(projects.id, storybooks.projectId))
        .where(and(eq(storybooks.id, id), isNull(projects.deletedAt)))
        .get();
      return row === undefined ? null : { ...row, files: decodeManifest(row.files) };
    },
    findReady: (projectId, selector) => findReady(db, projectId, selector),
    deleteOlderThan: (before) => deleteOlderThan(db, before),
  };
}
