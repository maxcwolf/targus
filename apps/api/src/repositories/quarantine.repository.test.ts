import { env } from 'cloudflare:workers';

import { describeQuarantineContract } from '../../test/support/contracts/quarantine.contract.ts';
import { newProject } from '../../test/support/fixtures.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { D1BuildRepository } from './build.repository.ts';
import { createProjectRepository } from './project.repository.ts';
import { createQuarantineRepository } from './quarantine.repository.ts';
import { createUserRepository } from './user.repository.ts';

describeQuarantineContract('createQuarantineRepository (local D1)', () => ({
  repository: createQuarantineRepository(env.DB),
  builds: new D1BuildRepository(env.DB),
  users: createUserRepository(env.DB),
  seedProject: async (key) => (await createProjectRepository(env.DB).create(newProject(key))).id,
}));

describeQuarantineContract('in-memory quarantine double', () => {
  const { builds, projects, quarantine, users } = createTestDeps();
  return {
    repository: quarantine,
    builds,
    users,
    seedProject: async (key) => (await projects.create(newProject(key))).id,
  };
});
