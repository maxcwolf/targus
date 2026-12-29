import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { describeProjectTokenContract } from '../../test/support/contracts/project-token.contract.ts';
import { newProject, newToken } from '../../test/support/fixtures.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createProjectRepository } from './project.repository.ts';
import { createProjectTokenRepository } from './project-token.repository.ts';
import { createUserRepository } from './user.repository.ts';

describeProjectTokenContract('createProjectTokenRepository (local D1)', () => ({
  tokens: createProjectTokenRepository(env.DB),
  projects: createProjectRepository(env.DB),
  users: createUserRepository(env.DB),
}));
describeProjectTokenContract('in-memory tokens double', () => {
  const { projectTokens: tokens, projects, users } = createTestDeps();
  return { tokens, projects, users };
});

// The Worker that predates `project_tokens` reads `projects.token_hash`. A rollback brings it back
// (ADR 0050), so a revoked token must be gone from there too.
describe('the hash of a revoked token in projects.token_hash (local D1)', () => {
  const tokens = createProjectTokenRepository(env.DB);
  const at = new Date('2026-03-01T00:00:00.000Z');

  /** A project whose first token was copied from the old column, and that has a second one. */
  async function migrated(key: string): Promise<string> {
    const { id } = await createProjectRepository(env.DB).create(newProject(key));
    await env.DB.prepare('UPDATE projects SET token_hash = ? WHERE id = ?')
      .bind(`token-hash-${key}`, id)
      .run();
    await tokens.create(id, newToken(`${key}-2`), at);
    return id;
  }

  const oldHash = async (id: string) =>
    env.DB.prepare('SELECT token_hash FROM projects WHERE id = ?').bind(id).first('token_hash');

  it('stays when another token is revoked, and goes with its own', async () => {
    const id = await migrated('legacy');
    const other = await migrated('legacy-other');

    expect(await tokens.revoke(id, 'token-legacy-2', at)).toBe(true);
    expect(await oldHash(id)).toBe('token-hash-legacy');

    expect(await tokens.revoke(id, 'token-legacy', at)).toBe(true);
    expect(await oldHash(id)).toBeNull();
    expect(await oldHash(other)).toBe('token-hash-legacy-other');
  });

  it('goes when every token of the project is revoked', async () => {
    const id = await migrated('legacy-all');

    await tokens.revokeAll(id, at);

    expect(await oldHash(id)).toBeNull();
  });
});
