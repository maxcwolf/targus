import { acceptedImageHash, isReviewable, TargusError } from '@targus/core';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { affectedLater, withdrawalFrom } from './later-builds.ts';
import { storyKey } from './quarantine.ts';
import type { ReviewerDecision } from './review-approvals.ts';

/** A failed undo or denial, which reads on after "Undo failed." */
function settledError(latest: BuildRecord, count: number): TargusError {
  const which = count === 1 ? '' : ` for ${String(count)} of these stories`;
  return new TargusError(
    'conflict',
    `Build #${String(latest.number)} of ${latest.branch} already has what was approved here${which}, ` +
      'so this would change nothing there. To go back, change the code and push it.',
  );
}

/** What the next build compares the story with after `snapshot`; null when it is gone or new. */
const acceptedIn = (snapshot: SnapshotRecord | undefined): string | null =>
  snapshot === undefined ? null : acceptedImageHash(snapshot);

/**
 * Refuse to take back an approval that the default branch has moved on from (ADR 0059). Once a later
 * build of it was compared with the approved image, that image is the baseline whatever becomes of the
 * approval, so undoing or denying it would look as if it worked and change nothing there. As long as
 * the newest baseline itself has the image only by that approval, it is taken back there too.
 */
export async function requireNotSettled(
  deps: Pick<ServiceDeps, 'builds' | 'log'>,
  project: Project,
  build: BuildRecord,
  { known, approvals }: ReviewerDecision,
  decided: readonly SnapshotRecord[],
): Promise<void> {
  const approved = decided.filter(({ review }) => review === 'approved');
  if (known === null || approved.length === 0) return;
  const line = { branch: project.defaultBranch, prNumber: null };
  const latest = await deps.builds.findLatestBaselineOnLine(project.id, build, line);
  if (latest === null || latest.id === build.id) return;

  const withdrawal = withdrawalFrom({ approvals: approvals(approved) }, known);
  // The default branch may have captured the approved look a few pixels different (ADR 0056).
  const looks = new Map(approved.map((s) => [storyKey(s), new Set([acceptedIn(s)])]));
  for (const later of await affectedLater(deps, project, build, withdrawal)) {
    const { branch, prNumber } = later.build;
    if (branch !== line.branch || prNumber !== null) continue;
    looks.get(storyKey(later.snapshot))?.add(acceptedIn(later.snapshot));
  }
  const inLatest = new Map(
    (await deps.builds.listSnapshots(latest.id)).map((s) => [storyKey(s), s]),
  );
  const isSettled = (snapshot: SnapshotRecord): boolean => {
    const there = inLatest.get(storyKey(snapshot));
    const isTakenBackThere =
      latest.number > build.number &&
      there !== undefined &&
      isReviewable(there) &&
      withdrawal.isAffected(latest, there);
    const isBaseline = looks.get(storyKey(snapshot))?.has(acceptedIn(there)) === true;
    return isBaseline && !isTakenBackThere;
  };
  const settled = approved.filter(isSettled);
  if (settled.length > 0) throw settledError(latest, settled.length);
}
