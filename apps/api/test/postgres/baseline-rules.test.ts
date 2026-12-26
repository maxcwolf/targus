import { describeBaselineRules } from '../support/scenarios/describe-scenarios.ts';
import { openTestPostgres } from './database.ts';
import { quarantineInPostgres } from './quarantine-rows.ts';

const postgres = await openTestPostgres('baseline_rules');

describeBaselineRules('on Postgres', () => ({
  repositories: postgres.repositories,
  quarantine: (row) => quarantineInPostgres(postgres, row),
}));
