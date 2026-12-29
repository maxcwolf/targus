import { env } from 'cloudflare:workers';

import {
  describeCommentContract,
  describeCommentsOfPrunedBuilds,
} from '../../test/support/contracts/comment.contract.ts';
import { newProject } from '../../test/support/fixtures.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { D1BuildRepository } from './build.repository.ts';
import { createCommentRepository } from './comment.repository.ts';
import { createProjectRepository } from './project.repository.ts';
import { createUserRepository } from './user.repository.ts';

const onD1 = () => ({
  repository: createCommentRepository(env.DB),
  builds: new D1BuildRepository(env.DB),
  users: createUserRepository(env.DB),
  seedProject: async (key: string) =>
    (await createProjectRepository(env.DB).create(newProject(key))).id,
});

describeCommentContract('createCommentRepository (local D1)', onD1);
describeCommentsOfPrunedBuilds('createCommentRepository (local D1)', onD1);

describeCommentContract('in-memory comments double', () => {
  const { builds, comments, projects, users } = createTestDeps();
  return {
    repository: comments,
    builds,
    users,
    seedProject: async (key) => (await projects.create(newProject(key))).id,
  };
});
