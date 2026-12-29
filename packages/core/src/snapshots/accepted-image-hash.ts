import type { ImageHash, Snapshot } from '../contracts/snapshot.ts';

/**
 * The image the next build compares this story against (plan.md section 6, rule 5, and ADR 0056):
 * the captured image of a `changed` or `new` story once it is approved, no image for a story whose
 * removal stands, and otherwise the baseline it was compared with. So the accepted image moves only
 * when somebody accepts one:
 *
 * - `unchanged` keeps the baseline too. The capture may differ from it by a few pixels, and taking
 *   it over would let small changes add up unseen, and would lose approvals given for the old image;
 * - `unstable`, `error` and `skipped` have no capture that was judged (ADR 0004, 0030, 0050);
 * - a `removed` story that waits for a reviewer, or whose removal was denied, is still expected.
 *
 * `null` for a new story nobody has approved yet.
 */
export function acceptedImageHash(
  snapshot: Pick<Snapshot, 'imageHash' | 'baselineHash' | 'state' | 'review'>,
): ImageHash | null {
  const { state, review, imageHash, baselineHash } = snapshot;
  const moves = state === 'changed' || state === 'new' || state === 'removed';
  return moves && review === 'approved' ? imageHash : baselineHash;
}
