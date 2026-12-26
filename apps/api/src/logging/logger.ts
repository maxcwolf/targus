import type { JobLogEntry } from './job-log.ts';
import type { RequestLogEntry } from './request-log.ts';

/** Where the lines go: `console` on the Worker, an array in tests. */
export interface Logger {
  write(entry: RequestLogEntry | JobLogEntry): void;
}
