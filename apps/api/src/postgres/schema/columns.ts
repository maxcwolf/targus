import { bigint, timestamp } from 'drizzle-orm/pg-core';

/** A point in time with millisecond precision, read as a `Date`. */
export const time = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });

/** An integer that may pass 2^31 but stays a safe JavaScript number. */
export const long = (name: string) => bigint(name, { mode: 'number' });
