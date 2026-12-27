import { and, eq, sql, type SQL } from 'drizzle-orm';

import type { FileRepository } from '../ports/file-repository.ts';
import { inJson, type PostgresDatabase } from './database.ts';
import { builds, projectFiles, projectImages, storybooks } from './schema.ts';

/** The files of the project that nothing names, uploaded before `before`. */
function unusedFiles(projectId: string, before: Date, limit: number): SQL {
  const uploadedBefore = sql`${projectFiles.createdAt} < ${sql.param(before, projectFiles.createdAt)}`;
  const inStorybook = sql`SELECT json_array_elements(${storybooks.files}::json) ->> 'hash' FROM ${storybooks} WHERE ${storybooks.projectId} = ${projectId}`;
  const named = (hash: typeof builds.storiesHash | typeof builds.modulesHash) =>
    sql`SELECT ${hash} FROM ${builds} WHERE ${builds.projectId} = ${projectId} AND ${hash} IS NOT NULL`;
  const inBuild = sql`${named(builds.storiesHash)} UNION ALL ${named(builds.modulesHash)}`;
  const thumbnails = sql`SELECT ${projectImages.thumbnailHash} FROM ${projectImages} WHERE ${projectImages.projectId} = ${projectId} AND ${projectImages.thumbnailHash} IS NOT NULL`;
  return sql`(SELECT ${projectFiles.hash} FROM ${projectFiles} WHERE ${projectFiles.projectId} = ${projectId} AND ${uploadedBefore} AND ${projectFiles.hash} NOT IN (${inStorybook}) AND ${projectFiles.hash} NOT IN (${inBuild}) AND ${projectFiles.hash} NOT IN (${thumbnails}) LIMIT ${limit})`;
}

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
        .onConflictDoUpdate({
          target: [projectFiles.projectId, projectFiles.hash],
          set: { createdAt: at },
        });
    },
    async forgetUnused(projectId, before, limit) {
      const unused = sql`${projectFiles.hash} IN ${unusedFiles(projectId, before, limit)}`;
      const forgotten = await db
        .delete(projectFiles)
        .where(and(eq(projectFiles.projectId, projectId), unused))
        .returning({ hash: projectFiles.hash });
      return forgotten.map((file) => file.hash);
    },
  };
}
