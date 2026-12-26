import { describeBaselineRules } from '../support/scenarios/describe-scenarios.ts';
import { openTestPostgres } from './database.ts';

const postgres = await openTestPostgres('baseline_rules');

describeBaselineRules('on Postgres', () => ({
  repositories: postgres.repositories,
}));
