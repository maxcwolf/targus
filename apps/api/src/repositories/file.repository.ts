import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { projectFiles } from '../db/schema.ts';
import type { FileRepository } from '../ports/file-repository.ts';

/** D1 adapter for `project_files`. */
export function createFileRepository(database: D1Database): FileRepository {
  const db = drizzle(database);
  return {
    async notUploaded(projectId, hashes) {
      if (hashes.length === 0) return [];
      // One JSON parameter for all the hashes: D1 binds at most 100 parameters.
      const rows = await db
        .select({ hash: projectFiles.hash })
        .from(projectFiles)
        .where(
          and(
            eq(projectFiles.projectId, projectId),
            sql`${projectFiles.hash} IN (SELECT value FROM json_each(${JSON.stringify(hashes)}))`,
          ),
        );
      const uploaded = new Set(rows.map((row) => row.hash));
      return hashes.filter((hash) => !uploaded.has(hash));
    },
    async record(projectId, file, at) {
      await db
        .insert(projectFiles)
        .values({ projectId, ...file, createdAt: at })
        .onConflictDoNothing({ target: [projectFiles.projectId, projectFiles.hash] });
    },
  };
}
