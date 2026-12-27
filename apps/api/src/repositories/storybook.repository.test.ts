import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { describeFileContract } from '../../test/support/contracts/file.contract.ts';
import { describeStorybookContract } from '../../test/support/contracts/storybook.contract.ts';
import { imageHash, newProject, sha } from '../../test/support/fixtures.ts';
import {
  createInMemoryMemberships,
  createInMemoryUsers,
} from '../../test/support/in-memory-auth.ts';
import { createInMemoryImages } from '../../test/support/in-memory-images.ts';
import {
  createInMemoryFiles,
  createInMemoryStorybooks,
} from '../../test/support/in-memory-storybooks.ts';
import { createInMemoryBuilds, createInMemoryProjects } from '../../test/support/in-memory.ts';
import { D1BuildRepository } from './build.repository.ts';
import { createFileRepository } from './file.repository.ts';
import { createImageRepository } from './image.repository.ts';
import { createProjectRepository } from './project.repository.ts';
import { createStorybookRepository } from './storybook.repository.ts';

const seedProject = async (key: string) =>
  (await createProjectRepository(env.DB).create(newProject(key))).id;

function inMemory() {
  const projects = createInMemoryProjects();
  return {
    projects,
    seedProject: async (key: string) => (await projects.create(newProject(key))).id,
  };
}

describeFileContract('createFileRepository (D1)', () => ({
  repository: createFileRepository(env.DB),
  storybooks: createStorybookRepository(env.DB),
  builds: new D1BuildRepository(env.DB),
  images: createImageRepository(env.DB),
  seedProject,
}));
describeFileContract('in-memory files double', () => {
  const { projects, seedProject } = inMemory();
  const memberships = createInMemoryMemberships({ users: createInMemoryUsers(), orgs: projects });
  const users = {
    storybooks: createInMemoryStorybooks(projects),
    builds: createInMemoryBuilds(projects),
    images: createInMemoryImages({ projects, memberships }),
  };
  return { repository: createInMemoryFiles(projects, users), ...users, seedProject };
});

describeStorybookContract('createStorybookRepository (D1)', () => ({
  repository: createStorybookRepository(env.DB),
  seedProject,
}));
describeStorybookContract('in-memory storybooks double', () => {
  const { projects, seedProject } = inMemory();
  return { repository: createInMemoryStorybooks(projects), seedProject };
});

describe('createStorybookRepository rows (D1)', () => {
  it('finds no Storybook of a deleted project', async () => {
    const projectId = await seedProject('sb-gone');
    const repository = createStorybookRepository(env.DB);
    await repository.open({
      id: 'sb-gone',
      projectId,
      sha: sha('a'),
      branch: 'main',
      prNumber: null,
      storybookVersion: null,
      manifest: '[]',
      manifestHash: imageHash('0'),
      fileCount: 0,
      totalBytes: 0,
      createdAt: new Date(0),
    });
    expect(await repository.findById('sb-gone')).not.toBeNull();

    await env.DB.prepare('UPDATE projects SET deleted_at = 1 WHERE id = ?').bind(projectId).run();

    expect(await repository.findById('sb-gone')).toBeNull();
  });
});
