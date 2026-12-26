import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import * as schema from './schema.ts';

/** Who wrote a row. No index: a user is never deleted, and nothing looks up what a user wrote. */
const authors = ['author_id', 'created_by', 'resolved_by'];

/** The first columns of every index and key that a lookup by foreign key could use. */
function leadingColumns(table: SQLiteTable): string[] {
  const { columns, indexes, primaryKeys } = getTableConfig(table);
  const indexed = indexes
    .filter(({ config }) => config.where === undefined)
    .map(({ config }) => config.columns[0]);
  const keys = primaryKeys.map((key) => key.columns[0]);
  const names = [...indexed, ...keys].flatMap((column) =>
    column !== undefined && 'name' in column ? [column.name] : [],
  );
  return [...names, ...columns.filter((column) => column.primary).map((column) => column.name)];
}

describe('the D1 schema', () => {
  // SQLite looks children up by foreign key when a parent row goes, and D1 bills every row read.
  it.each(Object.entries(schema))('indexes every foreign key of %s', (_, table) => {
    const covered = leadingColumns(table);
    const missing = getTableConfig(table)
      .foreignKeys.flatMap((key) => key.reference().columns.map((column) => column.name))
      .filter((name) => !covered.includes(name) && !authors.includes(name));

    expect(missing).toEqual([]);
  });
});
