import { and, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';

import { orgs, projects, projectTokens, users } from '../db/schema.ts';
import type { ProjectTokenRepository } from '../ports/project-token-repository.ts';
import { isLive, projectColumns, toProject } from './project-rows.ts';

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

/**
 * Revoke the tokens of a project that match `which`, and say how many there are. One revoked before
 * keeps its date. The same write clears their hashes from `projects.token_hash`, which a Worker that
 * predates `project_tokens` still authenticates with (ADR 0050).
 */
async function revokeTokens(
  db: DrizzleD1Database,
  projectId: string,
  which: SQL,
  at: Date,
): Promise<number> {
  const hashes = db
    .select({ hash: projectTokens.tokenHash })
    .from(projectTokens)
    .where(and(eq(projectTokens.projectId, projectId), isNotNull(projectTokens.revokedAt)));
  const revoke = db
    .update(projectTokens)
    .set({
      revokedAt: sql`coalesce(${projectTokens.revokedAt}, ${sql.param(at, projectTokens.revokedAt)})`,
    })
    .where(and(eq(projectTokens.projectId, projectId), which))
    .returning({ id: projectTokens.id });
  const forget = db
    .update(projects)
    .set({ tokenHash: null })
    .where(and(eq(projects.id, projectId), inArray(projects.tokenHash, hashes)));
  const [revoked] = await db.batch([revoke, forget]);
  return revoked.length;
}

/** D1 adapter for `project_tokens`. */
export function createProjectTokenRepository(database: D1Database): ProjectTokenRepository {
  const db = drizzle(database);

  return {
    async create(projectId, token, at) {
      await db.insert(projectTokens).values({ ...token, projectId, createdAt: at });
    },
    // Read from `project_tokens_token_hash_unique`.
    async findLive(tokenHash) {
      const row = await db
        .select({
          project: projectColumns,
          tokenId: projectTokens.id,
          lastUsedAt: projectTokens.lastUsedAt,
        })
        .from(projectTokens)
        .innerJoin(projects, eq(projects.id, projectTokens.projectId))
        .innerJoin(orgs, eq(orgs.id, projects.orgId))
        .where(and(eq(projectTokens.tokenHash, tokenHash), isNotRevoked, isLive))
        .get();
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
        .orderBy(desc(projectTokens.createdAt), desc(projectTokens.id)),
    revoke: async (projectId, tokenId, at) =>
      (await revokeTokens(db, projectId, eq(projectTokens.id, tokenId), at)) > 0,
    async revokeAll(projectId, at) {
      await revokeTokens(db, projectId, isNotRevoked, at);
    },
    async markUsed(tokenId, at) {
      await db.update(projectTokens).set({ lastUsedAt: at }).where(eq(projectTokens.id, tokenId));
    },
  };
}
