import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import type { ProjectTokenRepository } from '../ports/project-token-repository.ts';
import { byteOrder, type PostgresDatabase } from './database.ts';
import { isLive, projectColumns, toProject } from './project-rows.ts';
import { orgs, projects, projectTokens, users } from './schema.ts';

const isNotRevoked = isNull(projectTokens.revokedAt);

/** What a list of tokens shows: never the hash. */
const listedColumns = {
  id: projectTokens.id,
  name: projectTokens.name,
  hint: projectTokens.hint,
  createdBy: users.login,
  createdAt: projectTokens.createdAt,
  lastUsedAt: projectTokens.lastUsedAt,
  revokedAt: projectTokens.revokedAt,
};

/** Postgres adapter for `project_tokens`. */
export function createPostgresProjectTokenRepository(db: PostgresDatabase): ProjectTokenRepository {
  return {
    async create(projectId, token, at) {
      await db.insert(projectTokens).values({ ...token, projectId, createdAt: at });
    },
    // Read from `project_tokens_token_hash_unique`.
    async findLive(tokenHash) {
      const [row] = await db
        .select({
          project: projectColumns,
          tokenId: projectTokens.id,
          lastUsedAt: projectTokens.lastUsedAt,
        })
        .from(projectTokens)
        .innerJoin(projects, eq(projects.id, projectTokens.projectId))
        .innerJoin(orgs, eq(orgs.id, projects.orgId))
        .where(and(eq(projectTokens.tokenHash, tokenHash), isNotRevoked, isLive));
      if (row === undefined) return null;
      const { tokenId: id, lastUsedAt, project } = row;
      return { id, lastUsedAt, project: toProject(project) };
    },
    list: (projectId) =>
      db
        .select(listedColumns)
        .from(projectTokens)
        .leftJoin(users, eq(users.id, projectTokens.createdBy))
        .where(eq(projectTokens.projectId, projectId))
        .orderBy(desc(projectTokens.createdAt), sql`${byteOrder(projectTokens.id)} DESC`),
    async revoke(projectId, tokenId, at) {
      const revoked = await db
        .update(projectTokens)
        .set({
          revokedAt: sql`coalesce(${projectTokens.revokedAt}, ${sql.param(at, projectTokens.revokedAt)})`,
        })
        .where(and(eq(projectTokens.id, tokenId), eq(projectTokens.projectId, projectId)))
        .returning({ id: projectTokens.id });
      return revoked.length > 0;
    },
    async revokeAll(projectId, at) {
      await db
        .update(projectTokens)
        .set({ revokedAt: at })
        .where(and(eq(projectTokens.projectId, projectId), isNotRevoked));
    },
    async markUsed(tokenId, at) {
      await db.update(projectTokens).set({ lastUsedAt: at }).where(eq(projectTokens.id, tokenId));
    },
  };
}
