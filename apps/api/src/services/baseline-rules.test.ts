import { env } from 'cloudflare:workers';

import { createTestDeps, testConfig } from '../../test/support/in-memory.ts';
import { quarantineInD1 } from '../../test/support/quarantine-rows.ts';
import { describeBaselineRules } from '../../test/support/scenarios/describe-scenarios.ts';
import { createCloudflareStorage } from '../cloudflare/worker-deps.ts';

// test/postgres/baseline-rules.test.ts runs the same scenarios on Postgres.

describeBaselineRules('in memory', () => {
  const repositories = createTestDeps();
  return {
    repositories,
    quarantine: (row) => Promise.resolve(repositories.quarantine.all.push(row)),
  };
});

describeBaselineRules('on D1', () => ({
  repositories: createCloudflareStorage(env, testConfig),
  quarantine: (row) => quarantineInD1(env.DB, row),
}));
