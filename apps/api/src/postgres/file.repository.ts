import { and, eq } from 'drizzle-orm';

import type { FileRepository } from '../ports/file-repository.ts';
import { inJson, type PostgresDatabase } from './database.ts';
import { projectFiles } from './schema.ts';

/** Postgres adapter for `project_files`. */
export function createPostgresFileRepository(db: PostgresDatabase): FileRepository {
  return {
    async notUploaded(projectId, hashes) {
      if (hashes.length === 0) return [];
      const rows = await db
        .select({ hash: projectFiles.hash })
        .from(projectFiles)
        .where(and(eq(projectFiles.projectId, projectId), inJson(projectFiles.hash, hashes)));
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
