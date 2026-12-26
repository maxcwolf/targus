import { env } from 'cloudflare:workers';

import { describeQuarantineContract } from '../../test/support/contracts/quarantine.contract.ts';
import { newProject } from '../../test/support/fixtures.ts';
import { createInMemoryQuarantine } from '../../test/support/in-memory-quarantine.ts';
import { quarantineInD1 } from '../../test/support/quarantine-rows.ts';
import { createProjectRepository } from './project.repository.ts';
import { createQuarantineRepository } from './quarantine.repository.ts';

describeQuarantineContract('createQuarantineRepository (local D1)', () => ({
  repository: createQuarantineRepository(env.DB),
  seedProject: async (key) => (await createProjectRepository(env.DB).create(newProject(key))).id,
  add: (row) => quarantineInD1(env.DB, row),
}));

describeQuarantineContract('in-memory quarantine double', () => {
  const repository = createInMemoryQuarantine();
  return {
    repository,
    seedProject: (key) => Promise.resolve(`project-${key}`),
    add: (row) => Promise.resolve(repository.all.push(row)),
  };
});
