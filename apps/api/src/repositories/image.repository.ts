import { and, eq, isNull, lt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { images, orgMemberships, orgs, projectImages, projects } from '../db/schema.ts';
import {
  useRenewedAfterMs,
  type ImageRepository,
  type UploaderOrg,
} from '../ports/image-repository.ts';
import { forgetUnusedImages } from './image-retention.ts';
import { inJson } from './json-rows.ts';

/** The images whose last use before `at` is long enough ago to write down another. */
const usedLongBefore = (at: Date) =>
  lt(images.lastReferencedAt, new Date(at.getTime() - useRenewedAfterMs));

/**
 * Driven from the uploads of this one hash (project_images_hash_idx), so an image costs the rows of
 * the projects that uploaded it, however many tenants there are. An org with several such projects
 * is one row.
 */
async function selectUploaderOrgs(
  db: ReturnType<typeof drizzle>,
  hash: string,
  userId: string,
): Promise<UploaderOrg[]> {
  const rows = await db
    .selectDistinct({
      orgId: orgs.id,
      githubOrg: orgs.githubOrg,
      installationId: orgs.installationId,
      githubAccountId: orgs.githubAccountId,
      member: orgMemberships.member,
      checkedAt: orgMemberships.checkedAt,
    })
    .from(projectImages)
    .innerJoin(projects, and(eq(projects.id, projectImages.projectId), isNull(projects.deletedAt)))
    .innerJoin(orgs, eq(orgs.id, projects.orgId))
    .leftJoin(
      orgMemberships,
      and(eq(orgMemberships.userId, userId), eq(orgMemberships.orgId, orgs.id)),
    )
    .where(eq(projectImages.hash, hash));
  return rows.map(({ member, checkedAt, ...org }) => ({
    ...org,
    membership: member === null || checkedAt === null ? null : { member, checkedAt },
  }));
}

/** The `project_images` half: which project sent which image. */
function uploadQueries(
  database: D1Database,
): Pick<ImageRepository, 'recordUpload' | 'notUploadedBy' | 'uploaderOrgs'> {
  const db = drizzle(database);
  return {
    async recordUpload(projectId, hash, at) {
      await db
        .insert(projectImages)
        .values({ projectId, hash, createdAt: at })
        .onConflictDoNothing({ target: [projectImages.projectId, projectImages.hash] });
    },
    async notUploadedBy(projectId, hashes) {
      if (hashes.length === 0) return [];
      const rows = await db
        .select({ hash: projectImages.hash })
        .from(projectImages)
        .where(and(eq(projectImages.projectId, projectId), inJson(projectImages.hash, hashes)));
      const uploaded = new Set(rows.map((row) => row.hash));
      return hashes.filter((hash) => !uploaded.has(hash));
    },
    uploaderOrgs: (hash, userId) => selectUploaderOrgs(db, hash, userId),
  };
}

export function createImageRepository(database: D1Database): ImageRepository {
  const db = drizzle(database);

  return {
    async missing(hashes) {
      if (hashes.length === 0) return [];
      const rows = await db
        .select({ hash: images.hash })
        .from(images)
        .where(inJson(images.hash, hashes));
      const present = new Set(rows.map((row) => row.hash));
      return hashes.filter((hash) => !present.has(hash));
    },
    async record(image, at) {
      await db
        .insert(images)
        .values({ ...image, createdAt: at, lastReferencedAt: at })
        .onConflictDoUpdate({
          target: images.hash,
          set: { lastReferencedAt: at },
          setWhere: usedLongBefore(at),
        });
    },
    async touch(hashes, at) {
      if (hashes.length === 0) return;
      await db
        .update(images)
        .set({ lastReferencedAt: at })
        .where(and(inJson(images.hash, hashes), usedLongBefore(at)));
    },
    forgetUnused: (before, at, limit) => forgetUnusedImages(db, before, at, limit),
    ...uploadQueries(database),
  };
}
