import { env } from 'cloudflare:workers';

/**
 * Replays the committed D1 migrations on tables of their own, for a test of what one migration
 * does to rows that are already there. The test database itself is migrated already, so every
 * table and index a migration names gets `prefix` in front.
 */
export function replayMigrations(prefix: string) {
  const migrations = env.TEST_MIGRATIONS;
  const created = migrations.flatMap(({ queries }) =>
    queries.flatMap((query) => [...query.matchAll(/CREATE (?:TABLE|(?:UNIQUE )?INDEX) `(\w+)`/g)]),
  );
  const names = new Set(created.map(([, name]) => name));
  const scratch = (query: string) =>
    query.replace(/([`"])(\w+)\1/g, (quoted, quote: string, name: string) =>
      names.has(name) ? `${quote}${prefix}${name}${quote}` : quoted,
    );
  const statements = (queries: readonly string[]) =>
    queries.map((query) => env.DB.prepare(scratch(query)));
  return {
    /** Run SQL that names tables in backticks, as the migrations do. */
    run: <T>(query: string) => env.DB.prepare(scratch(query)).all<T>(),
    /** Apply every migration before the one numbered `number`. */
    async applyBefore(number: string): Promise<void> {
      const earlier = migrations.filter(({ name }) => name.slice(0, 4) < number);
      for (const { queries } of earlier) await env.DB.batch(statements(queries));
    },
    /** Apply the migration numbered `number` as wrangler does: all of it or nothing. */
    async apply(number: string): Promise<void> {
      const found = migrations.find(({ name }) => name.startsWith(number));
      await env.DB.batch(statements(found?.queries ?? []));
    },
  };
}
