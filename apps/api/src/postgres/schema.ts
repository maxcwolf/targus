// Postgres schema: the same tables, columns and indexes as the SQLite schema in ../db/schema.ts,
// which stays the source for D1 (ADR 0044), in the same files. Where Postgres needs a different
// column type:
//
// - a time is `timestamptz(3)`: milliseconds, as D1 stores and a JavaScript `Date` holds;
// - a GitHub id or a check run id is `bigint`, read as a number: they pass 2^31, and a check run
//   claim is minus a time in ms (see `checkRunClaim`);
// - a ratio is `double precision`, the 8-byte float of SQLite's REAL, not Postgres's 4-byte `real`;
// - a flag is `boolean`;
// - JSON stays `text`, as in SQLite, so both read back as the string that was written.
//
// test/postgres/schema-parity.test.ts fails when the two schemas name different tables, columns
// or indexes. After editing it run `yarn workspace @targus/api db:generate:postgres` and
// commit the new migration in migrations-postgres/.
export * from './schema/build-tables.ts';
export * from './schema/project-tables.ts';
export * from './schema/review-tables.ts';
export * from './schema/storybook-tables.ts';
