import { failureExitCode } from '../errors/exit-codes.ts';
import type { RunBuildOutput } from './run-build.ts';

export interface ExitFlags {
  /** `--exit-zero`: 0 once every build is published, whatever is in it. */
  readonly exitZero?: boolean;
  /** `--exit-code-on-changes`: fail when a change waits for a review or was denied. */
  readonly exitCodeOnChanges?: boolean;
}

/** How a run that published its builds ends (ADR 0058), and why when that is not 0. */
export interface RunExit {
  readonly code: number;
  readonly reason: string | null;
}

/** `1 change`, `3 changes`. */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function runExit(outputs: readonly RunBuildOutput[], flags: ExitFlags): RunExit {
  const summaries = outputs.map(({ response }) => response.summary);
  const errors = summaries.reduce((sum, { errorCount }) => sum + errorCount, 0);
  const changes = summaries.reduce((sum, s) => sum + s.pendingCount + s.deniedCount, 0);
  if (flags.exitZero === true) return { code: 0, reason: null };
  if (errors > 0) {
    const failed = plural(errors, 'snapshot', 'snapshots');
    return {
      code: failureExitCode,
      reason: `${failed} failed to render (--exit-zero ignores that)`,
    };
  }
  if (flags.exitCodeOnChanges === true && changes > 0) {
    const reason = `${plural(changes, 'change is', 'changes are')} not approved (--exit-code-on-changes)`;
    return { code: failureExitCode, reason };
  }
  return { code: 0, reason: null };
}
