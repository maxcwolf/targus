import { sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

// Many rows as one parameter. D1 binds at most 100 parameters to a statement, so a parameter per
// cell takes a statement for every five snapshots, and drizzle spends more CPU on building those
// than a Worker on the free plan has for the whole request. A JSON array that SQLite takes apart
// with `json_each` is one parameter, however many rows it has (ADR 0060).

/** D1 takes a string of 2,000,000 bytes. Kept well below it, since it is counted in characters. */
const maxJsonLength = 600_000;

/** `values` as JSON arrays that each fit in one D1 parameter: up to 3 bytes a character. */
export function jsonChunks(values: readonly unknown[], maxLength = maxJsonLength): string[] {
  const chunks: string[] = [];
  let items: string[] = [];
  let length = 0;
  for (const value of values) {
    const item = JSON.stringify(value);
    if (items.length > 0 && length + item.length > maxLength) {
      chunks.push(`[${items.join(',')}]`);
      items = [];
      length = 0;
    }
    items.push(item);
    length += item.length + 1;
  }
  if (items.length > 0) chunks.push(`[${items.join(',')}]`);
  return chunks;
}

/** Membership test against `values`, bound as one JSON parameter. */
export function inJson(column: SQLiteColumn | SQL, values: readonly string[]): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;
}

/** The columns a row type is stored in, with the property each one is of. */
export type RowColumns<T> = readonly (readonly [keyof T, SQLiteColumn])[];

/** `rows` as `jsonChunks`, each an array of its columns' values as SQLite stores them. */
export function jsonRows<T>(columns: RowColumns<T>, rows: readonly T[]): string[] {
  const stored = (row: T) =>
    columns.map(([key, column]) => (row[key] === null ? null : column.mapToDriverValue(row[key])));
  return jsonChunks(rows.map(stored));
}

/** The names of `columns`, as an `INSERT` lists them. */
export function columnNames(columns: readonly SQLiteColumn[]): SQL {
  return sql.join(
    columns.map(({ name }) => sql.identifier(name)),
    sql`, `,
  );
}

/** The first `count` values of a `jsonRows` array that `json_each` returned as `source`. */
export function jsonValues(source: string, count: number): SQL {
  const values = Array.from({ length: count }, (_, index) => `${source}.value ->> ${index}`);
  return sql.raw(values.join(', '));
}
