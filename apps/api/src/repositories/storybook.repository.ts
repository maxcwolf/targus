import { and, desc, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { projects, storybooks } from '../db/schema.ts';
import { decodeManifest, type StorybookRepository } from '../ports/storybook-repository.ts';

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
    async findReady(projectId, selector) {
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
    },
  };
}
