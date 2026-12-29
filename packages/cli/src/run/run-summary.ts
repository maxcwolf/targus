import {
  checkRunName,
  SnapshotState,
  type CheckRunMissing,
  type SubmitResultsResponse,
} from '@targus/core';

import { notMeasuredLines } from '../capture/clipped-lines.ts';
import { variantLabel } from '../capture/variant.ts';
import { baselineLine, shortSha } from './baseline-note.ts';
import type { RunBuildOutput } from './run-build.ts';
import { plural } from './run-exit.ts';

/** How many of the stories that failed the summary names. */
const maxErrors = 10;

/** What `targus run` prints when the build has no check, by reason other than `failed`. */
const missingCheck: Record<Exclude<CheckRunMissing, 'failed'>, string> = {
  no_installation: 'check: none (the project has no GitHub App installation)',
  no_github_app: 'check: none (the server has no GitHub App configured)',
  pending: 'check: still being created by an earlier attempt or a review',
};

/**
 * The check line. A server older than `checkRunMissing` sends no reason. When GitHub failed, the
 * next review creates the check, and a build with nothing to review gets no review, so running
 * `targus run` again is what retries it.
 */
function checkLine({ request, response }: RunBuildOutput): string {
  const { checkRun, checkRunMissing, summary } = response;
  if (checkRun !== null) return `check: ${checkRunName(request)} on ${shortSha(request.sha)}`;
  if (checkRunMissing !== 'failed') return missingCheck[checkRunMissing ?? 'no_installation'];
  const retry =
    summary.pendingCount > 0
      ? 'the next review of this build creates it'
      : 'run `targus run` again to retry';
  return `check: not created, GitHub failed; ${retry}`;
}

/** Whether the server took the build as the baseline of a project that had none (ADR 0056). */
function isFirstBuild({ request, response, baselineBuildId }: RunBuildOutput): boolean {
  const { trigger } = request;
  return baselineBuildId === null && trigger === 'main' && response.summary.status === 'accepted';
}

/** What came of the build, in words. */
export function outcome(output: RunBuildOutput): string {
  const { errorCount, deniedCount, pendingCount, status } = output.response.summary;
  const open = [
    ...(errorCount > 0 ? [`${plural(errorCount, 'snapshot', 'snapshots')} failed to render`] : []),
    ...(deniedCount > 0 ? [`${plural(deniedCount, 'change', 'changes')} denied`] : []),
    ...(pendingCount > 0 ? [`${plural(pendingCount, 'change', 'changes')} to review`] : []),
  ];
  if (open.length > 0) return open.join(', ');
  if (isFirstBuild(output)) {
    return `first build, ${plural(output.counts.new, 'snapshot is', 'snapshots are')} now the baseline`;
  }
  if (status === 'accepted') return 'every change is approved';
  const { quarantined } = output.counts;
  return quarantined > 0 ? `nothing to review, ${quarantined} quarantined` : 'no visual changes';
}

type Status = SubmitResultsResponse['summary']['status'];

const nextSteps: Partial<Record<Status, string>> = {
  failed: 'next: fix the stories that failed and run targus again',
  denied: 'next: change the denied stories and run targus again, or approve them in the review',
  pending: 'next: open the review and approve or deny each change',
};

/** What somebody has to do now, if anything, and what the check does until then. */
function nextLine(output: RunBuildOutput): string[] {
  if (isFirstBuild(output)) {
    return ['next: open a pull request, whose stories are compared with this build'];
  }
  const step = nextSteps[output.response.summary.status];
  if (step === undefined) return [];
  return [output.response.checkRun === null ? step : `${step}; the check passes only then`];
}

/** The stories that failed to render, each with the first line of its error. */
function errorLines({ results }: RunBuildOutput): string[] {
  const failed = results.filter(({ state }) => state === 'error');
  const named = failed.slice(0, maxErrors).map(({ storyId, variant, error }) => {
    const [line = ''] = (error ?? '').split('\n');
    return `  ${variantLabel(storyId, variant)}: ${line}`;
  });
  const more = failed.length - named.length;
  return more > 0 ? [...named, `  and ${more} more`] : named;
}

function countLines({ counts }: RunBuildOutput): string[] {
  // Changed and failing stories that do not hold the check back, and that no state counts.
  const setAside = counts.quarantined > 0 ? (['quarantined'] as const) : [];
  const states = [...SnapshotState.options, ...setAside];
  const width = Math.max(...states.map((state) => state.length));
  return states.map((state) => `  ${state.padEnd(width)}  ${String(counts[state]).padStart(4)}`);
}

/** The stories their own parameters skip, by name. */
function skippedLine({ skipped }: RunBuildOutput): string[] {
  const ids = skipped.filter(({ reason }) => reason === 'parameter').map(({ storyId }) => storyId);
  return ids.length === 0 ? [] : [`skipped by their parameters (${ids.length}): ${ids.join(', ')}`];
}

/** The stories nothing in the change can have affected (ADR 0064). */
function unaffectedLine({ skipped }: RunBuildOutput): string[] {
  const left = skipped.filter(({ reason }) => reason === 'unaffected').length;
  if (left === 0) return [];
  const stories = plural(left, 'story, which keeps its image', 'stories, which keep their images');
  return [`not affected by what changed: ${stories}`];
}

/** Says that a build of some stories is not a build of all of them. */
function partialLine({ skipped }: RunBuildOutput): string[] {
  const left = skipped.filter(({ reason }) => reason === 'filter').length;
  return left === 0
    ? []
    : [
        'partial build: --filter or --limit left out ' +
          plural(
            left,
            'story, which keeps its baseline and',
            'stories, which keep their baseline and',
          ) +
          ' any review that waits',
      ];
}

/**
 * What `targus run` ends with: the build id on its own `build: <id>` line (for scripts), a count
 * per state, what the build was compared with, and a last block that says what came of it, where to
 * look and what to do next.
 */
export function formatRunSummary(output: RunBuildOutput): string[] {
  const { build, request, response } = output;
  const baseline = baselineLine(output);
  return [
    `build: ${build.id}`,
    ...countLines(output),
    ...skippedLine(output),
    ...unaffectedLine(output),
    ...partialLine(output),
    ...(baseline === null ? [] : [baseline]),
    '',
    `build #${build.number} (${checkRunName(request)}): ${outcome(output)}`,
    ...errorLines(output),
    ...notMeasuredLines(request.notMeasured),
    `review: ${response.reviewUrl}`,
    checkLine(output),
    ...nextLine(output),
  ];
}
