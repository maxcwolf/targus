import {
  describeError,
  type LoggedError,
  type LogValue,
  type LogWarning,
  type ServiceLog,
} from './request-log.ts';

/**
 * The one line a job writes (ADR 0060): what it did, how long it took, why it failed. Jobs run on a
 * schedule, or after the request that left them something to do (ADR 0063).
 */
export interface JobLogEntry {
  readonly level: 'info' | 'warn' | 'error';
  readonly event: 'job';
  readonly job: string;
  /** The request the job ran for; absent when a schedule started it. */
  readonly requestId?: string;
  readonly durationMs: number;
  /** How much there was of what the job deals with; absent when it failed. */
  readonly counts?: Readonly<Record<string, number>>;
  readonly error?: LoggedError;
  readonly warnings?: readonly LogWarning[];
}

/** How a job ended. */
export type JobOutcome =
  { readonly counts: Readonly<Record<string, number>> } | { readonly error: unknown };

/** One job's log, which the use-cases it runs warn through. */
export class JobLog implements ServiceLog {
  private readonly warnings: LogWarning[] = [];

  constructor(
    private readonly job: string,
    private readonly startedAt: Date,
    private readonly requestId?: string,
  ) {}

  warn(event: string, fields: Readonly<Record<string, LogValue>> = {}): void {
    this.warnings.push({ ...fields, event });
  }

  entry(outcome: JobOutcome, finishedAt: Date): JobLogEntry {
    const error = 'error' in outcome ? describeError(outcome.error) : undefined;
    return {
      level: error ? 'error' : this.warnings.length > 0 ? 'warn' : 'info',
      event: 'job',
      job: this.job,
      ...(this.requestId !== undefined && { requestId: this.requestId }),
      durationMs: finishedAt.getTime() - this.startedAt.getTime(),
      ...('counts' in outcome && { counts: outcome.counts }),
      ...(error && { error }),
      ...(this.warnings.length > 0 && { warnings: [...this.warnings] }),
    };
  }
}
