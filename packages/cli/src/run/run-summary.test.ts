import type { StoryResult } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { errorResult } from './story-result.ts';
import { fakeOutput } from './run-build-output.fake.ts';
import { formatRunSummary } from './run-summary.ts';

/** The last block: everything after the empty line. */
function lastBlock(...args: Parameters<typeof fakeOutput>): string[] {
  const lines = formatRunSummary(fakeOutput(...args));
  return lines.slice(lines.indexOf('') + 1);
}

function failed(storyId: string, error: string, variant = 'default'): StoryResult {
  const nothing = { png: null, hash: null, width: 0, height: 0, stable: false, blank: null };
  const times = { renderMs: 0, captureMs: 0, attempts: 0 };
  const story = { id: storyId, variant, title: 'T', name: 'N', ...nothing, ...times, error };
  return errorResult(story, undefined);
}

describe('formatRunSummary', () => {
  it('prints the id, a count per state, the baseline, and what to do where', () => {
    expect(formatRunSummary(fakeOutput())).toEqual([
      'build: b1',
      '  unchanged    10',
      '  changed       2',
      '  new           1',
      '  removed       0',
      '  unstable      1',
      '  error         0',
      '  skipped       0',
      'baseline: build #6 (bbbbbbb)',
      '',
      'build #7 (targus/ios): 3 changes to review',
      'review: https://targus.test/builds/b1',
      'check: targus/ios on aaaaaaa',
      'next: open the review and approve or deny each change; the check passes only then',
    ]);
  });

  it('names the stories their parameters skip and counts the ones a flag left out', () => {
    const lines = formatRunSummary(
      fakeOutput({
        skipped: [
          { storyId: 'spinner--a', reason: 'parameter' },
          { storyId: 'button--a', reason: 'filter' },
          { storyId: 'button--b', reason: 'filter' },
        ],
      }),
    );

    expect(lines).toContain('skipped by their parameters (1): spinner--a');
    expect(lines).toContain(
      'partial build: --filter or --limit left out 2 stories, which keep their baseline and any review that waits',
    );
  });
});

describe('formatRunSummary of a build with quarantined stories', () => {
  const counts = { ...fakeOutput().counts, changed: 0, new: 0, quarantined: 2 };

  it('counts them, and does not say that nothing changed', () => {
    const lines = formatRunSummary(fakeOutput({ counts }, { status: 'passed', pendingCount: 0 }));

    expect(lines).toContain('  unchanged      10');
    expect(lines).toContain('  quarantined     2');
    expect(lines).toContain('build #7 (targus/ios): nothing to review, 2 quarantined');
  });
});

describe('the last block of formatRunSummary', () => {
  it('says there is nothing to do when nothing changed or everything is approved', () => {
    const closed = { pendingCount: 0, conclusion: 'success' } as const;

    expect(lastBlock({}, { ...closed, status: 'passed' })[0]).toBe(
      'build #7 (targus/ios): no visual changes',
    );
    const accepted = lastBlock({}, { ...closed, status: 'accepted' });
    expect(accepted[0]).toBe('build #7 (targus/ios): every change is approved');
    expect(accepted.at(-1)).toBe('check: targus/ios on aaaaaaa');
  });

  it('says a first build is the baseline from now on', () => {
    const { request } = fakeOutput();
    const main = { ...request, trigger: 'main' as const, prNumber: null };

    const lines = lastBlock(
      { request: main, baselineBuildId: null, baselineBuild: null },
      { status: 'accepted', pendingCount: 0 },
    );

    expect(lines[0]).toBe('build #7 (targus/ios): first build, 1 snapshot is now the baseline');
    expect(lines.at(-1)).toBe(
      'next: open a pull request, whose stories are compared with this build',
    );
  });

  it('repeats why stories that are taller than the screen are cut', () => {
    const request = { ...fakeOutput().request, notMeasured: 'update @targus/react-native' };

    expect(lastBlock({ request })).toContain(
      'warning: content below the fold is not captured: update @targus/react-native',
    );
  });

  it('names at most ten of the stories that failed, with the first line of each error', () => {
    const results = [
      failed('a--one', 'boom\n  at App.tsx', 'dark'),
      ...Array.from({ length: 11 }, (_, n) => failed(`b--${n}`, 'late')),
    ];

    const lines = lastBlock({ results }, { status: 'failed', errorCount: 12, deniedCount: 1 });

    expect(lines[0]).toBe(
      'build #7 (targus/ios): 12 snapshots failed to render, 1 change denied, 3 changes to review',
    );
    expect(lines[1]).toBe('  a--one@dark: boom');
    expect(lines).toContain('  and 2 more');
    expect(lines.at(-1)).toMatch(/^next: fix the stories that failed and run targus again;/);
  });
});

describe('the check line of formatRunSummary', () => {
  it.each([
    ['no_installation', 'check: none (the project has no GitHub App installation)'],
    ['no_github_app', 'check: none (the server has no GitHub App configured)'],
    ['failed', 'check: not created, GitHub failed; the next review of this build creates it'],
    ['pending', 'check: still being created by an earlier attempt or a review'],
    [null, 'check: none (the project has no GitHub App installation)'],
  ] as const)('says why there is no check (%s)', (checkRunMissing, line) => {
    const { response } = fakeOutput();

    const lines = lastBlock({ response: { ...response, checkRun: null, checkRunMissing } });

    expect(lines.at(-2)).toBe(line);
    expect(lines.at(-1)).toBe('next: open the review and approve or deny each change');
  });

  it('says to run again when GitHub failed and the build has nothing to review', () => {
    const { response } = fakeOutput({}, { status: 'passed', pendingCount: 0 });
    const missing = { checkRun: null, checkRunMissing: 'failed' as const };

    expect(lastBlock({ response: { ...response, ...missing } }).at(-1)).toBe(
      'check: not created, GitHub failed; run `targus run` again to retry',
    );
  });
});
