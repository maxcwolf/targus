// D1 schema (plan.md section 6, ADR 0050), one file per area in schema/. Every foreign key and
// every lookup the repositories run is indexed, to keep D1 row reads low (plan.md section 9);
// schema.test.ts checks the foreign keys.
//
// After editing it run `yarn workspace @targus/api db:generate` and commit the new migration in
// migrations/. `test/node/migration-drift.test.ts` fails when they disagree.
export * from './schema/build-tables.ts';
export * from './schema/project-tables.ts';
export * from './schema/review-tables.ts';
export * from './schema/storybook-tables.ts';
