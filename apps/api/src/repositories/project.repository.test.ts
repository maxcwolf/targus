import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { describeProjectContract } from '../../test/support/contracts/project.contract.ts';
import { describeProjectOrgContract } from '../../test/support/contracts/project-org.contract.ts';
import { newProject } from '../../test/support/fixtures.ts';
import { createInMemoryProjects, createTestDeps } from '../../test/support/in-memory.ts';
import { createMembershipRepository } from './membership.repository.ts';
import { createProjectRepository } from './project.repository.ts';
import { createUserRepository } from './user.repository.ts';

describeProjectContract('createProjectRepository (local D1)', () =>
  createProjectRepository(env.DB),
);
describeProjectContract('in-memory projects double', createInMemoryProjects);

describeProjectOrgContract('createProjectRepository (local D1)', () => ({
  projects: createProjectRepository(env.DB),
  users: createUserRepository(env.DB),
  memberships: createMembershipRepository(env.DB),
}));
describeProjectOrgContract('in-memory projects double', () => createTestDeps());

// What the interface neither returns nor sets, so only the rows can show it.
describe('createProjectRepository rows (local D1)', () => {
  const repository = createProjectRepository(env.DB);

  it('stores the first token in project_tokens, and nothing in the old column', async () => {
    await repository.create(newProject('rows-token'));

    const token = await env.DB.prepare('SELECT * FROM project_tokens WHERE project_id = ?')
      .bind('project-rows-token')
      .first();
    expect(token).toEqual({
      id: 'token-rows-token',
      project_id: 'project-rows-token',
      name: 'Default',
      token_hash: 'token-hash-rows-token',
      hint: 'abcd',
      created_by: null,
      created_at: Date.parse('2026-01-01T00:00:00.000Z'),
      last_used_at: null,
      revoked_at: null,
    });
    const old = await env.DB.prepare('SELECT token_hash FROM projects WHERE id = ?')
      .bind('project-rows-token')
      .first();
    expect(old).toEqual({ token_hash: null });
  });
});
