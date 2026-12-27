import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';

import { builds, quarantinedStories, snapshots, users } from '../db/schema.ts';
import type { QuarantineRef, QuarantineRepository } from '../ports/quarantine-repository.ts';

const q = quarantinedStories;

/**
 * The id of the newest snapshot of a quarantined story that is not `unchanged` or `skipped`. The cross
 * join makes SQLite start from the story's own snapshots, through `snapshots_story_history_idx`,
 * whose condition is repeated word for word.
 */
const latestSnapshot = sql`(SELECT s.id FROM ${snapshots} s CROSS JOIN ${builds} b WHERE b.id = s.build_id AND s.project_id = ${q.projectId} AND s.story_id = ${q.storyId} AND s.variant = ${q.variant} AND s.state NOT IN ('unchanged', 'skipped') AND b.platform = ${q.platform} ORDER BY b.number DESC LIMIT 1)`;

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
function selectWithLatest(db: DrizzleD1Database, projectId: string) {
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
    .orderBy(desc(q.createdAt), asc(q.storyId), asc(q.variant));
}

/** D1 adapter for `quarantined_stories`. */
export function createQuarantineRepository(database: D1Database): QuarantineRepository {
  const db = drizzle(database);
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
    async add({ variants, projectId, platform, storyId, reason, createdBy, createdAt }) {
      // One parameter for the variants: D1 binds at most 100, which is 14 rows (ADR 0060).
      await db.run(
        sql`INSERT INTO ${q} (project_id, platform, story_id, variant, reason, created_by, created_at) SELECT ${projectId}, ${platform}, ${storyId}, value, ${reason}, ${createdBy}, ${createdAt.getTime()} FROM json_each(${JSON.stringify(variants)}) WHERE true ON CONFLICT DO NOTHING`,
      );
    },
    async setReason(projectId, quarantine, reason) {
      await db.update(q).set({ reason }).where(isPartOf(projectId, quarantine));
    },
    async remove(projectId, quarantine) {
      await db.delete(q).where(isPartOf(projectId, quarantine));
    },
  };
}
