import { removedImageHash, type Approval } from '../contracts/approval.ts';
import type { ImageHash, ReviewState, SnapshotState } from '../contracts/snapshot.ts';
import { TargusError } from '../errors.ts';
import type { SnapshotOutcome } from '../build-status.ts';

/**
 * How many pixels of a story may differ from its baseline before it is `changed`. A number of
 * pixels, not a share of the image: a share that forgives noise on a phone screen also forgives a
 * missing badge (ADR 0055). The server owns the limit, `Project.maxDiffPixels` overrides it for a
 * project, and the CLI diffs with the one the server sends (ADR 0028).
 */
export const defaultMaxDiffPixels = 20;

/** What a diff measured, as far as the outcome depends on it. */
export interface MeasuredDiff {
  /** Differing pixels from `diffImages`, or `null` when no diff was computed. */
  readonly diffPixels: number | null;
  /** The two images differ in width or height, which is always a change. */
  readonly sizeChanged: boolean;
}

/** Whether a measured diff is small enough to be noise. One that was not measured is not. */
export function isWithinDiffLimit(diff: MeasuredDiff, maxDiffPixels: number): boolean {
  return !diff.sizeChanged && diff.diffPixels !== null && diff.diffPixels <= maxDiffPixels;
}

/** The approval fields `compareSnapshot` matches on, already scoped to the story and variant. */
export type ApprovalPair = Pick<Approval, 'fromHash' | 'toHash'>;

/** What `compareSnapshot` knows about one story in one build. */
export interface CompareSnapshotInput extends MeasuredDiff {
  /** This build's capture, or `null` when the story no longer exists. */
  readonly current: {
    /** The captured image; `null` exactly when the render errored, so there is no image. */
    readonly imageHash: ImageHash | null;
    /**
     * The story never held still and its still part shows no change, or cannot be told apart, so
     * it never blocks the build (ADR 0055).
     */
    readonly unstable: boolean;
    readonly error: string | null;
    /**
     * An image the CLI measured this capture to be the same picture as, within the limit, though
     * not byte for byte. An approval of that image covers this capture too.
     */
    readonly matchedApprovalHash?: ImageHash | null;
  } | null;
  /** The baseline build's accepted image for the story, or `null` when it lacks the story. */
  readonly baseline: { readonly imageHash: ImageHash } | null;
  /** The most pixels that may differ in an `unchanged` story. */
  readonly maxDiffPixels: number;
  /** Recorded approvals for this project, story and variant. */
  readonly approvals: readonly ApprovalPair[];
}

function hasApproval(
  approvals: readonly ApprovalPair[],
  fromHash: ImageHash | null,
  toHash: ImageHash,
): boolean {
  return approvals.some((approval) => approval.fromHash === fromHash && approval.toHash === toHash);
}

function outcome(state: SnapshotState, review: ReviewState): SnapshotOutcome {
  return { state, review };
}

/**
 * A story the baseline has but this build lacks. That needs no review, unless the build lost most
 * of its stories (`isMassRemoval`): then it is `pending` until a reviewer approves the removal, here
 * or in an earlier build.
 */
export function removedOutcome(
  baselineHash: ImageHash,
  mass: boolean,
  approvals: readonly ApprovalPair[],
): SnapshotOutcome {
  const settled = !mass || hasApproval(approvals, baselineHash, removedImageHash);
  return outcome('removed', settled ? 'approved' : 'pending');
}

/**
 * The image most recently approved for a story in place of `fromHash`, or `null`. `approvals` are
 * the story's, oldest first. An approved removal is not an image.
 */
export function approvedImageFrom(
  approvals: readonly ApprovalPair[],
  fromHash: ImageHash | null,
): ImageHash | null {
  const images = approvals.filter(
    (approval) => approval.fromHash === fromHash && approval.toHash !== removedImageHash,
  );
  return images.at(-1)?.toHash ?? null;
}

/** A capture that rendered: it must have an image to compare. */
function requireImage(imageHash: ImageHash | null): ImageHash {
  if (imageHash === null) {
    throw new TargusError('bad_request', 'a capture without an error needs an image hash');
  }
  return imageHash;
}

/** Whether this change was approved, for this very image or one the CLI found to look the same. */
function isApproved(
  { approvals, baseline }: CompareSnapshotInput,
  imageHash: ImageHash,
  matched: ImageHash | null | undefined,
): boolean {
  const from = baseline?.imageHash ?? null;
  return (
    hasApproval(approvals, from, imageHash) ||
    (matched != null && hasApproval(approvals, from, matched))
  );
}

/**
 * Classify one story against its baseline and carry approvals forward (plan.md section 6,
 * rules 2 to 4):
 *
 * - no capture but a baseline: `removed`, already `approved` (but see `removedOutcome`);
 * - the render errored: `error`, `pending` but never approvable, and it fails the build;
 * - no baseline: `new`, `approved` only if a new-story approval (`fromHash` null) matches;
 * - same hash: `unchanged`;
 * - unstable story: `unstable`, `approved` so it never blocks the build, though its capture
 *   never becomes the baseline (`acceptedImageHash`, ADR 0030). A story without a baseline is
 *   `new` first, so an `unstable` one always has a baseline to keep;
 * - the size is the same and no more than `maxDiffPixels` pixels differ: `unchanged`;
 * - otherwise `changed`, `approved` only if an approval of this change exists.
 *
 * A story that is in neither the build nor the baseline, and a capture with neither an error nor
 * an image, throw `TargusError('bad_request')`.
 */
export function compareSnapshot(input: CompareSnapshotInput): SnapshotOutcome {
  const { current, baseline } = input;
  if (current === null) {
    if (baseline === null) {
      throw new TargusError('bad_request', 'a story needs a capture or a baseline');
    }
    return removedOutcome(baseline.imageHash, false, []);
  }
  if (current.error !== null) return outcome('error', 'pending');
  const imageHash = requireImage(current.imageHash);
  const review = isApproved(input, imageHash, current.matchedApprovalHash) ? 'approved' : 'pending';
  if (baseline === null) return outcome('new', review);
  if (imageHash === baseline.imageHash) return outcome('unchanged', 'approved');
  if (current.unstable) return outcome('unstable', 'approved');
  if (isWithinDiffLimit(input, input.maxDiffPixels)) return outcome('unchanged', 'approved');
  return outcome('changed', review);
}
