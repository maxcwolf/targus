import {
  carriesOver,
  compareSnapshot,
  isMassRemoval,
  libraryStories,
  pinnedDiff,
  removedOutcome,
  TargusError,
  type AcceptedStory,
  type Build,
  type Clipped,
  type SkippedStory,
  type SnapshotOutcome,
  type StoryResult,
  type SubmitResultsRequest,
} from '@targus/core';

import type { ApprovedFrom } from '../ports/approval-repository.ts';
import type { SnapshotRecord } from '../ports/build-repository.ts';
import { loadApprovals, type ApprovalsByStory } from './accepted-images.ts';
import type { ServiceDeps } from './deps.ts';
import { storyKey } from './quarantine.ts';
import { waitingRecord, type WaitingStory } from './still-waiting.ts';

// The server's half of ADR 0016: the CLI measures, the server decides what each story is.

/** What every story of the build is compared against. */
export interface Comparison {
  /** Each story the baseline build has an accepted image of, by `storyKey`. */
  readonly baselines: ReadonlyMap<string, AcceptedStory>;
  /** Only of the stories an approval can matter to (`changesOf`). */
  readonly approvals: ApprovalsByStory;
  /** Those of `baselines` that were gone from the baseline build already, which nobody confirmed. */
  readonly unconfirmed: ReadonlySet<string>;
  /** The baseline's stories that a build with the same code may leave out, by id (ADR 0064). */
  readonly carriedStories: ReadonlySet<string>;
  /** What the images of `baselines` do not show of their story, by `storyKey` (ADR 0071). */
  readonly clipped: ReadonlyMap<string, Clipped>;
  readonly maxDiffPixels: number;
}

/** The stories whose outcome an approval can change: those that are not simply their baseline. */
function changesOf(
  { results, skipped }: SubmitResultsRequest,
  baselines: Comparison['baselines'],
): ApprovedFrom[] {
  const named = new Set(results.map(storyKey));
  const leftOut = new Set(skipped.map(({ storyId }) => storyId));
  const captured = results.flatMap(({ storyId, variant, imageHash }) => {
    const fromHash = baselines.get(storyKey({ storyId, variant }))?.imageHash ?? null;
    return imageHash === null || imageHash === fromHash ? [] : [{ storyId, variant, fromHash }];
  });
  const removed = [...baselines].flatMap(([key, { storyId, variant, imageHash }]) =>
    named.has(key) || leftOut.has(storyId) ? [] : [{ storyId, variant, fromHash: imageHash }],
  );
  return [...captured, ...removed];
}

/** The stories every variant of which carries over (ADR 0064). */
function carriedStoriesOf(snapshots: readonly SnapshotRecord[]): ReadonlySet<string> {
  const present = snapshots.filter(({ state }) => state !== 'removed');
  const carried = new Set(present.map(({ storyId }) => storyId));
  for (const snapshot of present) if (!carriesOver(snapshot)) carried.delete(snapshot.storyId);
  return carried;
}

/** What the accepted images leave out: only said on a row that is about that image. */
function clippedOf(
  snapshots: readonly SnapshotRecord[],
  baselines: Comparison['baselines'],
): Comparison['clipped'] {
  return new Map(
    snapshots.flatMap((snapshot) => {
      const { clipped, imageHash, baselineHash } = snapshot;
      const key = storyKey(snapshot);
      const isOfBaseline = baselines.get(key)?.imageHash === (imageHash ?? baselineHash);
      return clipped !== null && isOfBaseline ? [[key, clipped] as const] : [];
    }),
  );
}

export async function loadComparison(
  deps: Pick<ServiceDeps, 'approvals' | 'builds'>,
  build: Build,
  request: SubmitResultsRequest,
  maxDiffPixels: number,
): Promise<Comparison> {
  const { baselineBuildId } = build;
  const snapshots =
    baselineBuildId === null ? [] : await deps.builds.listSnapshots(baselineBuildId);
  const baselines = new Map(libraryStories(snapshots).map((story) => [storyKey(story), story]));
  const gone = snapshots.filter(({ state }) => state === 'removed').map(storyKey);
  const unconfirmed = new Set(gone.filter((key) => baselines.has(key)));
  const carriedStories = carriedStoriesOf(snapshots);
  const approvals = await loadApprovals(deps, build.projectId, changesOf(request, baselines));
  const clipped = clippedOf(snapshots, baselines);
  return { baselines, approvals, unconfirmed, carriedStories, clipped, maxDiffPixels };
}

/** The approved image the CLI found the capture to look like, if its approval from `from` stands. */
function standingMatch(
  result: StoryResult,
  from: string | null,
  { approvals }: Comparison,
): string | null {
  const { matchedApprovalHash: matched } = result;
  const ofStory = approvals.get(storyKey(result)) ?? [];
  return ofStory.some((a) => a.fromHash === from && a.toHash === matched) ? matched : null;
}

/** What one result is compared with, and whether it was judged at all. */
interface Compared {
  readonly baselineHash: string | null;
  readonly unstable: boolean;
}

/**
 * An unstable capture that looks like an approved image is kept with that image as its baseline,
 * so that the approved one stays the accepted image and no capture nobody reviewed becomes it
 * (ADR 0030). When that approval does not stand, the CLI's `unstable` was measured against the
 * wrong image, and the story is judged like any other.
 */
function comparedWith(result: StoryResult, key: string, comparison: Comparison): Compared {
  const baselineHash = comparison.baselines.get(key)?.imageHash ?? null;
  const unstable = result.state === 'unstable';
  if (!unstable || result.matchedApprovalHash === null) return { baselineHash, unstable };
  const matched = standingMatch(result, baselineHash, comparison);
  return matched === null ? { baselineHash, unstable: false } : { baselineHash: matched, unstable };
}

function outcomeOf(result: StoryResult, compared: Compared, comparison: Comparison) {
  const { baselineHash, unstable } = compared;
  const { imageHash, error, matchedApprovalHash } = result;
  const { diffPixels, sizeChanged } = pinnedDiff(result, baselineHash);
  // A result with neither an image nor an error says nothing, and `compareSnapshot` refuses it.
  const current =
    imageHash === null && error === null
      ? null
      : { imageHash, unstable: unstable && error === null, error, matchedApprovalHash };
  return compareSnapshot({
    current,
    baseline: baselineHash === null ? null : { imageHash: baselineHash },
    diffPixels,
    sizeChanged,
    maxDiffPixels: comparison.maxDiffPixels,
    approvals: comparison.approvals.get(storyKey(result)) ?? [],
  });
}

const undecided = { reviewedBy: null, reviewedAt: null };

/**
 * One stored snapshot per result. The state and review are the server's (ADR 0016 trusts the
 * CLI's measurement, not its classification), so a disagreeing CLI `state` is overwritten. The
 * measurement and diff image are kept only when the CLI measured them against the baseline compared
 * with here, so that all three refer to the stored `baselineHash` (ADR 0032).
 */
function recordFor(
  id: string,
  buildId: string,
  result: StoryResult,
  comparison: Comparison,
): SnapshotRecord {
  const compared = comparedWith(result, storyKey(result), comparison);
  const { baselineHash } = compared;
  const { diffRatio, diffPixels, diffHash } = pinnedDiff(result, baselineHash);
  return {
    id,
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
    clipped: result.clipped,
    ...outcomeOf(result, compared, comparison),
    ...undecided,
    blank: result.blank,
    error: result.error,
    skipReason: null,
    confirmRemoval: false,
    matchedApprovalHash: standingMatch(result, baselineHash, comparison),
  };
}

/** What became of a baseline story this build has no capture of. */
type Absence = SnapshotOutcome &
  Pick<SnapshotRecord, 'skipReason' | 'confirmRemoval' | 'error' | 'clipped'>;

/** A baseline story this build has no capture of. It is called what the baseline called it. */
function absentRecord(
  id: string,
  buildId: string,
  story: AcceptedStory,
  absence: Absence,
): SnapshotRecord {
  return {
    id,
    buildId,
    storyId: story.storyId,
    variant: story.variant,
    title: story.title,
    name: story.name,
    imageHash: null,
    width: null,
    height: null,
    baselineHash: story.imageHash,
    diffHash: null,
    diffRatio: null,
    diffPixels: null,
    diffThreshold: null,
    diffIncludeAntiAliasing: null,
    ignoredRegions: [],
    matchedApprovalHash: null,
    ...absence,
    ...undecided,
    blank: false,
  };
}

/**
 * The baseline stories without a result (plan.md section 6, rule 2): `skipped` when the run says it
 * left the story out, or when another variant of the story failed, else `removed`. When most of the
 * baseline is gone, a reviewer has to confirm. Stories that were gone before and that nobody confirmed
 * are asked about again, however few they are: approving some of a mass removal must not let the rest
 * pass.
 *
 * A story that fails is not captured in its other variants, or not in all of them, so that they are
 * missing does not say that they are gone (ADR 0062). They keep their baselines, with the error to
 * say why; the variant that failed is the one that holds the check back, if any does (ADR 0061).
 */
function absentRecords(
  deps: Pick<ServiceDeps, 'ids'>,
  buildId: string,
  absent: readonly AcceptedStory[],
  { results, skipped }: SubmitResultsRequest,
  comparison: Comparison,
): SnapshotRecord[] {
  const { baselines, unconfirmed } = comparison;
  const reasons = new Map(skipped.map(({ storyId, reason }) => [storyId, reason]));
  const errors = new Map(
    results.flatMap(({ storyId, error }) => (error === null ? [] : [[storyId, error]])),
  );
  const isRemoved = ({ storyId }: AcceptedStory) => !reasons.has(storyId) && !errors.has(storyId);
  const isUnconfirmed = (story: AcceptedStory) => unconfirmed.has(storyKey(story));
  const goneNow = absent.filter((story) => isRemoved(story) && !isUnconfirmed(story));
  const mass = isMassRemoval(goneNow.length, baselines.size - unconfirmed.size);
  return absent.map((story) => {
    const id = deps.ids.next();
    if (!isRemoved(story)) {
      const skipReason = reasons.get(story.storyId) ?? null;
      const error = skipReason === null ? (errors.get(story.storyId) ?? null) : null;
      const left = { state: 'skipped', review: 'approved', confirmRemoval: false } as const;
      const clipped = comparison.clipped.get(storyKey(story)) ?? null;
      return absentRecord(id, buildId, story, { ...left, skipReason, error, clipped });
    }
    const confirmRemoval = mass || isUnconfirmed(story);
    const approvals = comparison.approvals.get(storyKey(story)) ?? [];
    const outcome = removedOutcome(story.imageHash, confirmRemoval, approvals);
    const gone = { skipReason: null, error: null, clipped: null, confirmRemoval };
    return absentRecord(id, buildId, story, { ...outcome, ...gone });
  });
}

/**
 * A reviewer changed the baseline build while this one was open, so some stories were diffed
 * against a baseline that is no longer theirs and are stored without the CLI's diff (ADR 0032).
 */
function warnIfBaselineMoved(
  deps: Pick<ServiceDeps, 'log'>,
  buildId: string,
  results: readonly StoryResult[],
  comparison: Comparison,
): void {
  const moved = results.filter((result) => {
    const { baselineHash } = comparedWith(result, storyKey(result), comparison);
    return pinnedDiff(result, baselineHash).baselineMoved;
  });
  if (moved.length > 0) deps.log.warn('baseline_moved', { buildId, stories: moved.length });
}

/**
 * A story is left out as `unaffected` because its baseline shows what this commit's code draws. A
 * reviewer may have undone or denied that since the run asked, and then nothing says so.
 */
function refuseUnproven(skipped: readonly SkippedStory[], { carriedStories }: Comparison): void {
  const unproven = skipped.find(
    ({ storyId, reason }) => reason === 'unaffected' && !carriedStories.has(storyId),
  );
  if (unproven === undefined) return;
  throw new TargusError(
    'conflict',
    `${unproven.storyId} was left out as not affected, but its baseline is not accepted: a review ` +
      'changed the baseline during the run. Run `targus run` again',
  );
}

/** The snapshots to store for the results of `buildId`, `waiting` being what `stillWaiting` found. */
export function classifyResults(
  deps: Pick<ServiceDeps, 'ids' | 'log'>,
  buildId: string,
  request: SubmitResultsRequest,
  comparison: Comparison,
  waiting: readonly WaitingStory[],
): SnapshotRecord[] {
  const { results, skipped } = request;
  refuseUnproven(skipped, comparison);
  const seen = new Set<string>();
  const records = results.map((result) => {
    const key = storyKey(result);
    if (seen.has(key)) {
      const { storyId, variant } = result;
      throw new TargusError('bad_request', `duplicate result for ${storyId} (${variant})`);
    }
    seen.add(key);
    return recordFor(deps.ids.next(), buildId, result, comparison);
  });
  warnIfBaselineMoved(deps, buildId, results, comparison);
  const { baselines } = comparison;
  const carried = waiting.flatMap((story) => {
    const key = storyKey(story.snapshot);
    const record = waitingRecord(story, baselines.get(key)?.imageHash ?? null);
    if (record === null || seen.has(key)) return [];
    seen.add(key);
    return [{ ...record, id: deps.ids.next(), buildId }];
  });
  const absent = [...baselines].filter(([key]) => !seen.has(key)).map(([, story]) => story);
  return [...records, ...carried, ...absentRecords(deps, buildId, absent, request, comparison)];
}
