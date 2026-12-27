import {
  buildStatusFromTally,
  isReviewable,
  tallySnapshots,
  TargusError,
  type BuildStatusSummary,
  type Quarantine,
  type StoryResult,
  type SubmitResultsRequest,
  type SubmitResultsResponse,
} from '@targus/core';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { loadApprovals } from './accepted-images.ts';
import { announceResults, type AnnounceDeps } from './announce.ts';
import { acceptIfAsked, serverApprover } from './auto-accept.ts';
import { maxDiffPixelsOf, requireBuild } from './build.service.ts';
import { awaitsResults } from './build-lifetime.ts';
import { createCheckRun, reviewUrlOf } from './check-run.ts';
import { classifyResults, loadComparison } from './classify-results.ts';
import { checkDueNow, commitDecision, pairOf } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { isIn, quarantineOf, storyKey } from './quarantine.ts';
import { asApprovable } from './review-approvals.ts';
import { recountIfStale } from './recount.ts';
import { replayResults, resultsDigest } from './results-replay.ts';
import { stillWaiting } from './still-waiting.ts';

type ResultsDeps = AnnounceDeps & Pick<ServiceDeps, 'approvals' | 'github' | 'images'>;

/**
 * Every image a result names must be one this project uploaded. Images are shared between tenants,
 * so without this a project could adopt another tenant's image by naming its hash, and then read it
 * back as its own.
 */
async function requireUploaded(
  deps: ResultsDeps,
  project: Project,
  results: readonly StoryResult[],
): Promise<void> {
  const named = results.flatMap((r) => [r.imageHash, r.diffHash, r.matchedApprovalHash]);
  const hashes = [...new Set(named.filter((hash) => hash !== null))];
  await deps.images.touch(hashes, deps.clock.now());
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
 * Whether `build` is the first of its platform and target on the default branch, so that there is
 * nothing to compare it with and its stories become the baseline without a review (ADR 0056).
 */
async function isFirstBuild(
  deps: ResultsDeps,
  { id, defaultBranch }: Project,
  build: BuildRecord,
  partial: boolean,
): Promise<boolean> {
  const { baselineBuildId, prNumber, branch } = build;
  if (partial || baselineBuildId !== null || prNumber !== null || branch !== defaultBranch) {
    return false;
  }
  return (await deps.builds.findLatestBaselineOnLine(id, build, { branch, prNumber })) === null;
}

/** The new stories of a first build, approved. A story that failed to render stays an error. */
function approveNew(records: readonly SnapshotRecord[], now: Date): SnapshotRecord[] {
  const approved = {
    review: 'approved',
    reviewedBy: serverApprover,
    reviewedAt: now.toISOString(),
  } as const;
  return records.map((record) =>
    record.state === 'new' && record.review === 'pending' ? { ...record, ...approved } : record,
  );
}

/** What results are stored with, besides themselves. */
interface StoredWith {
  readonly digest: string;
  /** The stories they are counted without. */
  readonly quarantined: ReadonlyMap<string, Quarantine>;
}

/** Classify the results and store them. False when the build got its results meanwhile. */
async function storeResults(
  deps: ResultsDeps,
  project: Project,
  build: BuildRecord,
  request: SubmitResultsRequest,
  { digest, quarantined }: StoredWith,
): Promise<boolean> {
  const now = deps.clock.now();
  const comparison = await loadComparison(deps, build, request, maxDiffPixelsOf(deps, project));
  const waiting = await stillWaiting(deps, build, request);
  const classified = classifyResults(deps, build.id, request, comparison, waiting);
  // Only a filter leaves out stories that may have changed (ADR 0064).
  const partial = request.skipped.some(({ reason }) => reason === 'filter');
  const isFirst = await isFirstBuild(deps, project, build, partial);
  const records = isFirst ? approveNew(classified, now) : classified;
  const tally = tallySnapshots(records, isIn(quarantined));
  return deps.builds.completeWithResults(build.id, records, {
    status: buildStatusFromTally(tally).status,
    tally,
    completedAt: now,
    resultsDigest: digest,
    partial,
    unaffectedCount: records.filter(
      ({ state, skipReason }) => state === 'skipped' && skipReason === 'unaffected',
    ).length,
    firstBuild: isFirst && records.some(({ state }) => state === 'new'),
    checkDueAt: checkDueNow(deps, project),
  });
}

const isPending = (snapshot: SnapshotRecord): boolean =>
  isReviewable(snapshot) && snapshot.review === 'pending';

/**
 * Approve the pending stories of a build that was just stored whose change was approved on another
 * build since the approvals were read. That review could not see this build yet, and this build did
 * not see that approval, so without this second look both would leave the story pending.
 */
async function approveMeanwhile(
  deps: ResultsDeps,
  project: Project,
  build: BuildRecord,
): Promise<BuildStatusSummary> {
  const summary = buildStatusFromTally(build.tally);
  if (summary.pendingCount === 0) return summary;
  const pending = (await deps.builds.listSnapshots(build.id)).filter(isPending);
  const changes = pending.map((snapshot) => pairOf(build.projectId, snapshot));
  const approvals = await loadApprovals(deps, build.projectId, changes);
  const approvedNow = (snapshots: readonly SnapshotRecord[]) =>
    snapshots.filter((snapshot) => {
      if (!isPending(snapshot)) return false;
      const known = approvals.get(storyKey(snapshot)) ?? [];
      return asApprovable(snapshot)
        .map((shown) => pairOf(build.projectId, shown))
        .some((pair) =>
          known.some((a) => a.fromHash === pair.fromHash && a.toHash === pair.toHash),
        );
    });
  if (approvedNow(pending).length === 0) return summary;
  const committed = await commitDecision(deps, project, build, approvedNow, {
    review: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    approvals: () => ({ record: [], withdraw: [] }),
  });
  return committed.summary;
}

/**
 * `POST /api/builds/:id/results`: classify every story against the baseline and the project's
 * approvals, store the snapshots and the folded build status in one write, accept the changes when
 * the run asked for that (ADR 0058), then create the check run (once; when that fails the response
 * says so and the next review creates it). The write applies only while the build has none, so a racing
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
  if (!awaitsResults(build)) return replayResults(deps, project, build, { request, digest });
  requireSameLimit(deps, project, request);
  await requireUploaded(deps, project, request.results);
  const quarantined = await quarantineOf(deps, build);
  const isStored = await storeResults(deps, project, build, request, { digest, quarantined });
  const completed = await requireBuild(deps, project, buildId);
  if (!isStored) return replayResults(deps, project, completed, { request, digest });

  const stored = await recountIfStale(deps, project, completed, quarantined);
  const meanwhile = await approveMeanwhile(deps, project, stored);
  const summary = await acceptIfAsked(deps, project, stored, request, meanwhile);
  await announceResults(deps, project, stored);
  const outcome = await createCheckRun(deps, project, stored);
  return {
    build: { id: build.id, number: build.number },
    summary,
    reviewUrl: reviewUrlOf(deps, build.id),
    ...('id' in outcome
      ? { checkRun: { id: outcome.id }, checkRunMissing: null }
      : { checkRun: null, checkRunMissing: outcome.missing }),
  };
}
