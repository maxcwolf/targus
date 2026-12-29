import { and, eq, lt, notExists, or, sql } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';

import { approvals, images, projectImages, snapshots } from '../db/schema.ts';
import { inJson } from './json-rows.ts';

// `ImageRepository.forgetUnused` (ADR 0060). The Postgres adapter has the same queries.

/**
 * Those of `hashes` that something names. No index leads from an image to its snapshots, as it would
 * cost every build a write per story: this reads the table once, and only when images are unused.
 * Only the snapshots that name one of them are taken apart, as D1 may bill each part as a row.
 */
async function stillNamed(
  db: DrizzleD1Database,
  hashes: readonly string[],
): Promise<ReadonlySet<string>> {
  const { imageHash, baselineHash, diffHash } = snapshots;
  const namesOne = or(...[imageHash, baselineHash, diffHash].map((hash) => inJson(hash, hashes)));
  const rows = await db.all<{ hash: string }>(
    sql`SELECT named.value AS hash FROM ${snapshots} JOIN json_each(json_array(${imageHash}, ${baselineHash}, ${diffHash})) AS named WHERE ${namesOne} AND ${inJson(sql`named.value`, hashes)} UNION SELECT ${approvals.toHash} FROM ${approvals} WHERE ${inJson(approvals.toHash, hashes)}`,
  );
  return new Set(rows.map((row) => row.hash));
}

export async function forgetUnusedImages(
  db: DrizzleD1Database,
  before: Date,
  at: Date,
  limit: number,
): Promise<string[]> {
  const isUnused = lt(images.lastReferencedAt, before);
  const longest = db.select({ hash: images.hash }).from(images).where(isUnused);
  const found = await longest.orderBy(images.lastReferencedAt).limit(limit);
  if (found.length === 0) return [];
  const hashes = found.map((image) => image.hash);
  const named = await stillNamed(db, hashes);
  const unused = hashes.filter((hash) => !named.has(hash));
  const row = db.select().from(images).where(eq(images.hash, projectImages.hash));
  const [, forgotten] = await db.batch([
    db
      .update(images)
      .set({ lastReferencedAt: at })
      .where(inJson(images.hash, [...named])),
    // A build that has just named one of them has touched it before it could rely on it.
    db
      .delete(images)
      .where(and(inJson(images.hash, unused), isUnused))
      .returning({ hash: images.hash }),
    db.delete(projectImages).where(and(inJson(projectImages.hash, unused), notExists(row))),
  ]);
  return forgotten.map((image) => image.hash);
}
