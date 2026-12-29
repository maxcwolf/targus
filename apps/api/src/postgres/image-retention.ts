import { and, eq, lt, notExists, sql } from 'drizzle-orm';

import { inJson, type PostgresDatabase } from './database.ts';
import { approvals, images, projectImages, snapshots } from './schema.ts';

// `ImageRepository.forgetUnused` (ADR 0060). The D1 adapter has the same queries.

/** Those of `hashes` that something names, from one read of the snapshots. */
async function stillNamed(
  db: PostgresDatabase,
  hashes: readonly string[],
): Promise<ReadonlySet<string>> {
  const { imageHash, baselineHash, diffHash } = snapshots;
  const named = sql<string>`named.hash`;
  const lateral = sql`LATERAL (VALUES (${imageHash}), (${baselineHash}), (${diffHash})) AS named(hash)`;
  const shown = await db
    .selectDistinct({ hash: named })
    .from(snapshots)
    .crossJoin(lateral)
    .where(inJson(named, hashes));
  const approved = await db
    .selectDistinct({ hash: approvals.toHash })
    .from(approvals)
    .where(inJson(approvals.toHash, hashes));
  return new Set([...shown, ...approved].map((row) => row.hash));
}

export async function forgetUnusedImages(
  db: PostgresDatabase,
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
  return db.transaction(async (tx) => {
    await tx
      .update(images)
      .set({ lastReferencedAt: at })
      .where(inJson(images.hash, [...named]));
    // A build that has just named one of them has touched it before it could rely on it.
    const forgotten = await tx
      .delete(images)
      .where(and(inJson(images.hash, unused), isUnused))
      .returning({ hash: images.hash });
    const row = tx.select().from(images).where(eq(images.hash, projectImages.hash));
    await tx.delete(projectImages).where(and(inJson(projectImages.hash, unused), notExists(row)));
    return forgotten.map((image) => image.hash);
  });
}
