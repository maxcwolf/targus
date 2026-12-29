import { env } from 'cloudflare:workers';

import { createTestDeps, testConfig } from '../../test/support/in-memory.ts';
import { describeBaselineRules } from '../../test/support/scenarios/describe-scenarios.ts';
import { createCloudflareStorage } from '../cloudflare/worker-deps.ts';

// test/postgres/baseline-rules.test.ts runs the same scenarios on Postgres.

describeBaselineRules('in memory', () => ({ repositories: createTestDeps() }));

describeBaselineRules('on D1', () => ({
  repositories: createCloudflareStorage(env, testConfig),
}));
