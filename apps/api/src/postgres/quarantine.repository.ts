import { and, desc, eq, getTableColumns, sql } from 'drizzle-orm';

import type { QuarantineRef, QuarantineRepository } from '../ports/quarantine-repository.ts';
import { byteOrder, type PostgresDatabase } from './database.ts';
import { builds, quarantinedStories, snapshots, users } from './schema.ts';

const q = quarantinedStories;

/**
 * The id of the newest snapshot of a quarantined story that is not `unchanged` or `skipped`, through
 * `snapshots_story_history_idx`, whose condition is repeated word for word.
 */
const latestSnapshot = sql`(SELECT s.id FROM ${snapshots} s JOIN ${builds} b ON b.id = s.build_id WHERE s.project_id = ${q.projectId} AND s.story_id = ${q.storyId} AND s.variant = ${q.variant} AND s.state NOT IN ('unchanged', 'skipped') AND b.platform = ${q.platform} ORDER BY b.number DESC LIMIT 1)`;

/** The rows of one quarantine: those of the story that were written together. */
const isPartOf = (projectId: string, { platform, storyId, createdAt }: QuarantineRef) =>
  and(
    eq(q.projectId, projectId),
    eq(q.platform, platform),
    eq(q.storyId, storyId),
    eq(q.createdAt, createdAt),
  );

const quarantineColumns = {
  ...getTableColumns(q),
  login: users.login,
  avatarUrl: users.avatarUrl,
};

type Row = typeof q.$inferSelect & { readonly login: string; readonly avatarUrl: string };

function toRecord({ platform, storyId, variant, reason, createdAt, login, avatarUrl }: Row) {
  const quarantine = { reason, by: { login, avatarUrl }, at: createdAt.toISOString() };
  return { platform, storyId, variant, quarantine };
}

/** The quarantined stories of a project with the build each last gave trouble in. */
function selectWithLatest(db: PostgresDatabase, projectId: string) {
  return db
    .select({
      story: quarantineColumns,
      title: snapshots.title,
      name: snapshots.name,
      latest: { snapshotId: snapshots.id, state: snapshots.state },
      build: {
        id: builds.id,
        number: builds.number,
        target: builds.target,
        createdAt: builds.createdAt,
      },
    })
    .from(q)
    .innerJoin(users, eq(users.id, q.createdBy))
    .innerJoin(snapshots, eq(snapshots.id, latestSnapshot))
    .innerJoin(builds, eq(builds.id, snapshots.buildId))
    .where(eq(q.projectId, projectId))
    .orderBy(desc(q.createdAt), byteOrder(q.storyId), byteOrder(q.variant));
}

/** Postgres adapter for `quarantined_stories`. */
export function createPostgresQuarantineRepository(db: PostgresDatabase): QuarantineRepository {
  return {
    async listForPlatform(projectId, platform) {
      const rows = await db
        .select(quarantineColumns)
        .from(q)
        .innerJoin(users, eq(users.id, q.createdBy))
        .where(and(eq(q.projectId, projectId), eq(q.platform, platform)));
      return rows.map(toRecord);
    },
    async listForProject(projectId) {
      const rows = await selectWithLatest(db, projectId);
      return rows.map(({ story, title, name, latest, build }) => ({
        ...toRecord(story),
        title,
        name,
        latest: { ...latest, build: { ...build, createdAt: build.createdAt.toISOString() } },
      }));
    },
    async add({ variants, ...quarantine }) {
      const rows = variants.map((variant) => ({ ...quarantine, variant }));
      await db.insert(q).values(rows).onConflictDoNothing();
    },
    async setReason(projectId, quarantine, reason) {
      await db.update(q).set({ reason }).where(isPartOf(projectId, quarantine));
    },
    async remove(projectId, quarantine) {
      await db.delete(q).where(isPartOf(projectId, quarantine));
    },
  };
}
