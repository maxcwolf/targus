import { acceptedImageHash, isReviewable, TargusError } from '@targus/core';

import type { BuildLine, BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { affectedLater, withdrawalFrom, type PassedOn } from './later-builds.ts';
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

/** An approval somebody takes back: of which build, and on which of its stories it was. */
interface TakenBack {
  readonly build: BuildRecord;
  readonly approved: readonly SnapshotRecord[];
  readonly withdrawal: PassedOn;
}

type SettledDeps = Pick<ServiceDeps, 'builds' | 'log'>;

/** Every variant of every story in the newest baseline, by `storyKey`. */
async function storiesOf({ builds }: SettledDeps, build: BuildRecord) {
  return new Map((await builds.listSnapshots(build.id)).map((s) => [storyKey(s), s]));
}

const isOn = (line: BuildLine, { branch, prNumber }: BuildLine): boolean =>
  branch === line.branch && prNumber === line.prNumber;

/**
 * What each approved story is accepted as in `build` and in the builds of `line` that have it by the
 * approval: they may have captured the approved look a few pixels different (ADR 0056).
 */
async function looksOn(
  deps: SettledDeps,
  project: Project,
  line: BuildLine,
  { build, approved, withdrawal }: TakenBack,
) {
  const looks = new Map(approved.map((s) => [storyKey(s), new Set([acceptedIn(s)])]));
  for (const later of await affectedLater(deps, project, build, withdrawal)) {
    if (!isOn(line, later.build)) continue;
    looks.get(storyKey(later.snapshot))?.add(acceptedIn(later.snapshot));
  }
  return looks;
}

/** Refuse when `latest`, the newest baseline of the default branch, has the image for good. */
async function requireNotOnDefaultBranch(
  deps: SettledDeps,
  project: Project,
  line: BuildLine,
  takenBack: TakenBack,
): Promise<void> {
  const { build, approved, withdrawal } = takenBack;
  const latest = await deps.builds.findLatestBaselineOnLine(project.id, build, line);
  if (latest === null || latest.id === build.id) return;
  const looks = await looksOn(deps, project, line, takenBack);
  const inLatest = await storiesOf(deps, latest);
  const settled = approved.filter((snapshot) => {
    const there = inLatest.get(storyKey(snapshot));
    const isTakenBackThere =
      latest.number > build.number &&
      there !== undefined &&
      isReviewable(there) &&
      withdrawal.isAffected(latest, there);
    const isBaseline = looks.get(storyKey(snapshot))?.has(acceptedIn(there)) === true;
    return isBaseline && !isTakenBackThere;
  });
  if (settled.length > 0) throw settledError(latest, settled.length);
}

/**
 * Refuse when `line`, a pull request or branch, has no other baseline than its own builds, and the
 * newest was compared with the approved image: the story is no change there, so nobody can review it.
 */
async function requireNotOnOwnLine(
  deps: SettledDeps,
  project: Project,
  line: BuildLine,
  takenBack: TakenBack,
): Promise<void> {
  const { builds } = deps;
  const { build, approved } = takenBack;
  const latest = await builds.findLatestBaselineOnLine(project.id, build, line);
  if (latest?.baselineBuildId == null || latest.number <= build.number) return;
  const comparedWith = await builds.findAnyById(latest.baselineBuildId);
  if (comparedWith === null || !isOn(line, comparedWith)) return;
  const looks = await looksOn(deps, project, line, takenBack);
  const inLatest = await storiesOf(deps, latest);
  const settled = approved.filter((snapshot) => {
    const there = inLatest.get(storyKey(snapshot));
    if (there === undefined || isReviewable(there)) return false;
    return looks.get(storyKey(snapshot))?.has(acceptedIn(there)) === true;
  });
  if (settled.length > 0) throw settledError(latest, settled.length);
}

/** How many of the newest builds of a branch are searched for one of its pull request. */
const searchedBuilds = 20;

/** The pull request that the branch of `build` got after it (`ports/newer-on-line.ts`), if any. */
async function laterPullRequest(
  { builds }: SettledDeps,
  build: BuildRecord,
): Promise<BuildLine | undefined> {
  if (build.prNumber !== null || build.trigger !== 'pr') return undefined;
  const { projectId, branch, platform, target } = build;
  const newest = await builds.listCompletedOnBranch(
    projectId,
    { branch, platform, target },
    { pullRequests: true, limit: searchedBuilds },
  );
  return newest.find((other) => other.prNumber !== null && other.number > build.number);
}

/**
 * Refuse to take back an approval that the default branch has moved on from (ADR 0059). Once a later
 * build of it was compared with the approved image, that image is the baseline whatever becomes of the
 * approval, so undoing or denying it would look as if it worked and change nothing there. As long as
 * the newest baseline itself has the image only by that approval, it is taken back there too. The same
 * goes for a pull request that is compared with its own builds, having no baseline on that branch, also
 * when the approval was given on the branch before it had the pull request.
 */
export async function requireNotSettled(
  deps: SettledDeps,
  project: Project,
  build: BuildRecord,
  { known, approvals }: ReviewerDecision,
  decided: readonly SnapshotRecord[],
): Promise<void> {
  const approved = decided.filter(({ review }) => review === 'approved');
  if (known === null || approved.length === 0) return;
  const withdrawal = withdrawalFrom({ approvals: approvals(approved) }, known);
  const takenBack = { build, approved, withdrawal };
  const defaultLine = { branch: project.defaultBranch, prNumber: null };
  await requireNotOnDefaultBranch(deps, project, defaultLine, takenBack);
  if (isOn(defaultLine, build)) return;
  await requireNotOnOwnLine(deps, project, build, takenBack);
  const pullRequest = await laterPullRequest(deps, build);
  if (pullRequest !== undefined) await requireNotOnOwnLine(deps, project, pullRequest, takenBack);
}
