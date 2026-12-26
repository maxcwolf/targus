import { env } from 'cloudflare:workers';

import { describeProjectTokenContract } from '../../test/support/contracts/project-token.contract.ts';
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
