import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { describeProjectContract } from '../../test/support/contracts/project.contract.ts';
import { newProject } from '../../test/support/fixtures.ts';
import { createInMemoryProjects } from '../../test/support/in-memory.ts';
import { createProjectRepository } from './project.repository.ts';

describeProjectContract('createProjectRepository (local D1)', () =>
  createProjectRepository(env.DB),
);
describeProjectContract('in-memory projects double', createInMemoryProjects);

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

  it('finds no project by a revoked token', async () => {
    await repository.create(newProject('rows-revoked'));

    await env.DB.prepare(
      "UPDATE project_tokens SET revoked_at = 1 WHERE id = 'token-rows-revoked'",
    ).run();

    expect(await repository.findByTokenHash('token-hash-rows-revoked')).toBeNull();
    expect(await repository.findById('project-rows-revoked')).not.toBeNull();
  });

  it('finds no deleted project, whose repository can have another one', async () => {
    const { id, repo } = await repository.create(newProject('rows-gone'));

    await env.DB.prepare('UPDATE projects SET deleted_at = 1 WHERE id = ?').bind(id).run();

    expect(await repository.findById(id)).toBeNull();
    expect(await repository.findByRepo(repo)).toBeNull();
    expect(await repository.findByTokenHash('token-hash-rows-gone')).toBeNull();
    expect((await repository.listAll()).map((project) => project.id)).not.toContain(id);
    const again = await repository.create(newProject('rows-again', { repo }));
    expect((await repository.findByRepo(repo))?.id).toBe(again.id);
  });
});
