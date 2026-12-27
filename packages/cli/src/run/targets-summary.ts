import { isDevice, type PreparedTarget } from './prepare-target.ts';
import type { RunBuildOutput } from './run-build.ts';
import { outcome } from './run-summary.ts';

/** What came of one target of a run. */
export interface TargetOutcome {
  readonly prepared: PreparedTarget;
  readonly output: RunBuildOutput | null;
  /** Why there is no build, or null. */
  readonly error: Error | null;
  /** How to publish what was captured, when a capture is there to be published. */
  readonly publishCommand: string | null;
}

const quoted = (value: string): string => (/^[\w.-]+$/.test(value) ? value : `"${value}"`);

/** The flag that makes the same command capture this target alone. */
function flagFor(prepared: PreparedTarget): string {
  const { target } = prepared;
  // A simulator of the user's is the only iOS device of its run.
  if (!isDevice(prepared) || 'udid' in prepared.simulator) return `--platform ${target.kind}`;
  return `--device ${quoted(target.buildTarget ?? prepared.simulator.type.name)}`;
}

/** What to do about the targets that failed: publish what was captured, and capture the others. */
function nextSteps(failed: readonly TargetOutcome[]): string[] {
  const commands = failed.flatMap(({ publishCommand }) => publishCommand ?? []);
  const flags = failed.flatMap(({ prepared, publishCommand }) =>
    publishCommand === null && prepared.target.kind !== 'dir' ? [flagFor(prepared)] : [],
  );
  return [
    ...(flags.length === 0
      ? []
      : [
          `To run ${failed.length === 1 ? 'it' : 'one'} alone, add ${flags.join(' or ')} to the ` +
            'same command',
        ]),
    ...(commands.length === 0 ? [] : [`To publish what was captured: ${commands.join(', ')}`]),
  ];
}

function row({ prepared, output, error }: TargetOutcome): [string, string, string, string] {
  const { target, device } = prepared;
  const name = device ?? target.kind;
  if (output === null) return [name, 'failed', error?.message.split('\n')[0] ?? '', ''];
  const { build, response } = output;
  return [name, `build #${build.number}`, outcome(output), response.reviewUrl];
}

/** What a run of several targets ends with: a line for each, and how to run a failed one again. */
export function formatTargetsSummary(outcomes: readonly TargetOutcome[]): string[] {
  if (outcomes.length < 2) return [];
  const rows = outcomes.map(row);
  const width = (column: number): number =>
    Math.max(...rows.map((cells) => cells[column]?.length ?? 0));
  // An error is as long as it is, and nothing follows it.
  const results = Math.max(...rows.map(([, , result, url]) => (url === '' ? 0 : result.length)));
  const lines = rows.map(([name, build, result, url]) =>
    `${name.padEnd(width(0))}  ${build.padEnd(width(1))}  ${result.padEnd(results)}  ${url}`.trimEnd(),
  );
  const failed = outcomes.filter(({ output }) => output === null);
  if (failed.length === 0) return ['', ...lines];
  const what = outcomes.every(({ prepared }) => prepared.target.kind === 'ios')
    ? 'devices'
    : 'captures';
  return [
    '',
    ...lines,
    `${failed.length} of ${outcomes.length} ${what} failed`,
    ...nextSteps(failed),
  ];
}
