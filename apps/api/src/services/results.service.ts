import {
  buildStatusFromTally,
  compareSnapshot,
  pinnedDiff,
  tallySnapshots,
  TargusError,
  type ApprovalPair,
  type Build,
  type CompareSnapshotInput,
  type StoryResult,
  type SubmitResultsRequest,
  type SubmitResultsResponse,
} from '@targus/core';

import type { SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { baselineEntries, maxDiffPixelsOf, requireBuild } from './build.service.ts';
import { createCheckRun, followNewerReviews, reviewUrlOf } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';
import { replayResults, resultsDigest } from './results-replay.ts';

type ResultsDeps = Pick<
  ServiceDeps,
  'approvals' | 'builds' | 'clock' | 'config' | 'github' | 'ids' | 'images' | 'log'
>;

/** What every story of the build is compared against. */
interface Comparison {
  /** Accepted image of each baseline story, by `storyKey`. */
  readonly baselines: ReadonlyMap<string, string>;
  /** Approvals of each story, by `storyKey`. */
  readonly approvals: ReadonlyMap<string, ApprovalPair[]>;
  readonly maxDiffPixels: number;
}

const storyKey = (storyId: string, variant: string): string => `${storyId}\u0000${variant}`;

async function loadComparison(
  deps: ResultsDeps,
  project: Project,
  build: Build,
): Promise<Comparison> {
  const baselineSnapshots =
    build.baselineBuildId === null ? [] : await deps.builds.listSnapshots(build.baselineBuildId);
  const baselines = new Map(
    baselineEntries(baselineSnapshots).map((entry) => [
      storyKey(entry.storyId, entry.variant),
      entry.imageHash,
    ]),
  );
  const approvals = new Map<string, ApprovalPair[]>();
  for (const approval of await deps.approvals.listForProject(project.id)) {
    const key = storyKey(approval.storyId, approval.variant);
    approvals.set(key, [...(approvals.get(key) ?? []), approval]);
  }
  return { baselines, approvals, maxDiffPixels: maxDiffPixelsOf(deps, project) };
}

/** The capture as `compareSnapshot` sees it. An errored story has no image, so its hash is null. */
function currentOf(result: StoryResult): CompareSnapshotInput['current'] {
  if (result.error !== null) return { imageHash: null, unstable: false, error: result.error };
  if (result.imageHash === null) return null;
  return { imageHash: result.imageHash, unstable: result.state === 'unstable', error: null };
}

/**
 * One stored snapshot per result. The state and review are the server's (ADR 0016 trusts the
 * CLI's measurement, not its classification), so a disagreeing CLI `state` is overwritten. The
 * measurement and diff image are kept only when the CLI measured them against the baseline compared
 * with here, so that all three refer to the stored `baselineHash` (ADR 0032).
 */
function recordFor(
  deps: ResultsDeps,
  buildId: string,
  result: StoryResult,
  comparison: Comparison,
): SnapshotRecord {
  const key = storyKey(result.storyId, result.variant);
  const baselineHash = comparison.baselines.get(key) ?? null;
  const { diffRatio, diffPixels, sizeChanged, diffHash } = pinnedDiff(result, baselineHash);
  const outcome = compareSnapshot({
    current: currentOf(result),
    baseline: baselineHash === null ? null : { imageHash: baselineHash },
    diffPixels,
    sizeChanged,
    maxDiffPixels: comparison.maxDiffPixels,
    approvals: comparison.approvals.get(key) ?? [],
  });
  return {
    id: deps.ids.next(),
    buildId,
    storyId: result.storyId,
    variant: result.variant,
    title: result.title,
    name: result.name,
    imageHash: result.imageHash,
    width: result.width,
    height: result.height,
    baselineHash,
    diffHash,
    diffRatio,
    diffPixels,
    diffThreshold: result.diffThreshold,
    diffIncludeAntiAliasing: result.diffIncludeAntiAliasing,
    ignoredRegions: result.ignoredRegions,
    state: outcome.state,
    review: outcome.review,
    reviewedBy: null,
    reviewedAt: null,
    blank: result.blank,
    error: result.error,
    skipReason: null,
  };
}

/** A baseline story this build did not report (plan.md section 6, rule 2). */
function removedRecord(
  deps: ResultsDeps,
  buildId: string,
  key: string,
  baselineHash: string,
): SnapshotRecord {
  const [storyId = '', variant = ''] = key.split('\u0000');
  return {
    ...compareSnapshot({
      current: null,
      baseline: { imageHash: baselineHash },
      diffPixels: null,
      sizeChanged: false,
      maxDiffPixels: 0,
      approvals: [],
    }),
    id: deps.ids.next(),
    buildId,
    storyId,
    variant,
    title: null,
    name: null,
    imageHash: null,
    width: null,
    height: null,
    baselineHash,
    diffHash: null,
    diffRatio: null,
    diffPixels: null,
    diffThreshold: null,
    diffIncludeAntiAliasing: null,
    ignoredRegions: [],
    reviewedBy: null,
    reviewedAt: null,
    blank: false,
    error: null,
    skipReason: null,
  };
}

/**
 * A reviewer changed the baseline build while this one was open, so some stories were diffed
 * against a baseline that is no longer theirs and are stored without the CLI's diff (ADR 0032).
 */
function warnIfBaselineMoved(
  deps: ResultsDeps,
  buildId: string,
  results: readonly StoryResult[],
  comparison: Comparison,
): void {
  const moved = results.filter((result) => {
    const baselineHash = comparison.baselines.get(storyKey(result.storyId, result.variant));
    return pinnedDiff(result, baselineHash ?? null).baselineMoved;
  });
  if (moved.length > 0) deps.log.warn('baseline_moved', { buildId, stories: moved.length });
}

function classify(
  deps: ResultsDeps,
  buildId: string,
  results: readonly StoryResult[],
  comparison: Comparison,
): SnapshotRecord[] {
  const seen = new Set<string>();
  const records = results.map((result) => {
    const key = storyKey(result.storyId, result.variant);
    if (seen.has(key)) {
      throw new TargusError(
        'bad_request',
        `duplicate result for ${result.storyId} (${result.variant})`,
      );
    }
    seen.add(key);
    return recordFor(deps, buildId, result, comparison);
  });
  const removed = [...comparison.baselines]
    .filter(([key]) => !seen.has(key))
    .map(([key, hash]) => removedRecord(deps, buildId, key, hash));
  warnIfBaselineMoved(deps, buildId, results, comparison);
  return [...records, ...removed];
}

/**
 * Every capture and diff a result names must be an image this project uploaded. Images are
 * shared between tenants, so without this a project could adopt another tenant's image by
 * naming its hash, and then read it back as its own.
 */
async function requireUploaded(
  deps: ResultsDeps,
  project: Project,
  results: readonly StoryResult[],
): Promise<void> {
  const named = results.flatMap((result) => [result.imageHash, result.diffHash]);
  const hashes = [...new Set(named.filter((hash) => hash !== null))];
  const [foreign] = await deps.images.notUploadedBy(project.id, hashes);
  if (foreign !== undefined) {
    throw new TargusError('bad_request', `image ${foreign} was not uploaded by this project`);
  }
}

/**
 * Results judged with another limit than the project's would let a story be stored as changed
 * with no diff image, so they are refused. Only a limit that changed while the build was open, or
 * a client that ignored `POST /api/builds`, gets here (ADR 0028).
 */
function requireSameLimit(
  deps: ResultsDeps,
  project: Project,
  request: SubmitResultsRequest,
): void {
  const limit = maxDiffPixelsOf(deps, project);
  if (request.maxDiffPixels !== limit) {
    throw new TargusError(
      'conflict',
      `the results allow ${request.maxDiffPixels} differing pixels in an unchanged story, but ` +
        `this project allows ${limit}: run \`targus run\` again`,
    );
  }
}

/**
 * `POST /api/builds/:id/results`: classify every story against the baseline and the project's
 * approvals, store the snapshots and the folded build status in one write, then create the
 * check run (once; when that fails the response says so and the next review creates it). The write applies only while the build is `in_progress`, so a racing
 * second submission never half-stores a build. A submission for a build that already has
 * results is a replay when it is the same request, answered as the first was, and otherwise a
 * `conflict` (ADR 0031).
 */
export async function submitResults(
  deps: ResultsDeps,
  project: Project,
  buildId: string,
  request: SubmitResultsRequest,
): Promise<SubmitResultsResponse> {
  const build = await requireBuild(deps, project, buildId);
  const digest = await resultsDigest(request);
  if (build.status !== 'in_progress') return replayResults(deps, project, build, digest);
  requireSameLimit(deps, project, request);
  await requireUploaded(deps, project, request.results);
  const records = classify(
    deps,
    build.id,
    request.results,
    await loadComparison(deps, project, build),
  );
  const tally = tallySnapshots(records);
  const summary = buildStatusFromTally(tally);
  const completion = {
    status: summary.status,
    tally,
    completedAt: deps.clock.now(),
    resultsDigest: digest,
  };
  if (!(await deps.builds.completeWithResults(build.id, records, completion))) {
    return replayResults(deps, project, await requireBuild(deps, project, buildId), digest);
  }

  const outcome = await createCheckRun(deps, project, build, summary);
  // A review may have committed while the check run was being created (ADR 0026).
  if ('id' in outcome) await followNewerReviews(deps, project, build, { version: 0, summary });
  return {
    build: { id: build.id, number: build.number },
    summary,
    reviewUrl: reviewUrlOf(deps, build.id),
    ...('id' in outcome
      ? { checkRun: { id: outcome.id }, checkRunMissing: null }
      : { checkRun: null, checkRunMissing: outcome.missing }),
  };
}
