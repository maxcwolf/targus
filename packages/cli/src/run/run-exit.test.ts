import { describe, expect, it } from 'vitest';

import { fakeOutput } from './run-build-output.fake.ts';
import { runExit, type ExitFlags } from './run-exit.ts';

const clean = fakeOutput({}, { pendingCount: 0, status: 'passed' });
const pending = fakeOutput();
const denied = fakeOutput({}, { pendingCount: 0, deniedCount: 1, status: 'denied' });
const broken = fakeOutput({}, { errorCount: 1, status: 'failed' });

const codeOf = (outputs: Parameters<typeof runExit>[0], flags: ExitFlags = {}) =>
  runExit(outputs, flags).code;

describe('runExit', () => {
  it('is 0 for a published build, also with changes, and 1 when a story failed', () => {
    expect([clean, pending, denied, broken].map((output) => codeOf([output]))).toEqual([
      0, 0, 0, 1,
    ]);
    expect(codeOf([clean, broken])).toBe(1);
    expect(runExit([broken], {}).reason).toBe(
      '1 snapshot failed to render (--exit-zero ignores that)',
    );
  });

  it('is 1 on changes nobody approved with --exit-code-on-changes', () => {
    const flags = { exitCodeOnChanges: true };

    expect([clean, pending, denied].map((output) => codeOf([output], flags))).toEqual([0, 1, 1]);
    expect(runExit([pending, denied], flags).reason).toBe(
      '4 changes are not approved (--exit-code-on-changes)',
    );
  });

  it('is always 0 with --exit-zero', () => {
    expect(codeOf([broken, pending], { exitZero: true, exitCodeOnChanges: true })).toBe(0);
  });
});
