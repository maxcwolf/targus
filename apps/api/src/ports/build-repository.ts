import type {
  Approval,
  Build,
  BuildRepository,
  BuildScope,
  BuildStatus,
  NewBuild,
  Platform,
  ReviewState,
  Snapshot,
  SnapshotTally,
} from '@targus/core';

import type { ApprovalIdentity } from './approval-repository.ts';

// The builds port of the API: the records it stores and the reads and writes its use-cases need.
// Every storage implementation (D1 today) and the in-memory double implement it and run the same
// contract suites (test/support/contracts/build*.contract.ts).
/** A stored snapshot, which is the wire `Snapshot` as it is. */
export type SnapshotRecord = Snapshot;

/** A stored build: the wire `Build` plus its persisted snapshot tally. */
export interface BuildRecord extends Build {
  readonly tally: SnapshotTally;
  /** SHA-256 of its story-details document; null when it has none. */
  readonly storiesHash: string | null;
  /** SHA-256 of its module list, gzipped as the CLI sent it (ADR 0064); null when it has none. */
  readonly modulesHash: string | null;
  /** How many of its skipped stories a change could not affect (ADR 0064). */
  readonly unaffectedCount: number;
  /**
   * Since when GitHub may show an older state of the build's check than the stored one, or when it
   * last could not be told; null once it has been (ADR 0059).
   */
  readonly checkDueAt: string | null;
}

/** What a decision changes in `approvals`, in the same transaction as the decision itself. */
export interface ApprovalChanges {
  /** Approvals to record; a pair already approved keeps its approval. */
  readonly record: readonly { readonly id: string; readonly approval: Approval }[];
  /** Pairs whose approval is withdrawn. */
  readonly withdraw: readonly ApprovalIdentity[];
}

/** A reviewer's decision on some snapshots of a build, and the status it folds the build to. */
export interface ReviewCommit {
  readonly snapshotIds: readonly string[];
  readonly review: ReviewState;
  /** Both null for an approval carried over from another build, as on a snapshot that got it here. */
  readonly reviewedBy: string | null;
  readonly reviewedAt: Date | null;
  readonly status: BuildStatus;
  readonly tally: SnapshotTally;
  readonly approvals: ApprovalChanges;
  /** See `BuildRecord.checkDueAt`; null when the project has no GitHub App to tell. */
  readonly checkDueAt: Date | null;
}

/** What `completeWithResults` writes on the build when its results arrive. */
export interface BuildCompletion {
  readonly status: BuildStatus;
  readonly tally: SnapshotTally;
  readonly completedAt: Date;
  /** SHA-256 of the results request, so a resend of it can be told from other results. */
  readonly resultsDigest: string;
  /** See `Build.partial`. */
  readonly partial: boolean;
  /** See `BuildRecord.unaffectedCount`. */
  readonly unaffectedCount: number;
  /**
   * See `Build.firstBuild`. The new stories the server approved are then also recorded as
   * approvals, in the same transaction, so that a branch older than this build does not have the
   * same images reviewed.
   */
  readonly firstBuild: boolean;
  /** As in `ReviewCommit`. */
  readonly checkDueAt: Date | null;
}

/** The builds of a branch, or, with a number, of a pull request from it. */
export interface BuildLine {
  readonly branch: string;
  readonly prNumber: number | null;
}

/** A pull request, from whatever branch, or a branch without its pull requests. */
export type NewsLine = { readonly prNumber: number } | { readonly branch: string };

/** A build's snapshots as of one read, and the review version they were read at. */
export interface BuildReviewRead {
  readonly version: number;
  readonly snapshots: SnapshotRecord[];
}

/** A build to open, with the caller's idempotency key when it sent one (ADR 0027). */
export interface NewApiBuild extends NewBuild {
  readonly idempotencyKey?: string | null;
}

/** Which of a project's builds to list: those that match every field given. */
export interface BuildFilter {
  readonly branch?: string | undefined;
  readonly platform?: Platform | undefined;
  readonly status?: BuildStatus | undefined;
  readonly prNumber?: number | undefined;
}

/** Which page of a project's builds to read. */
export interface BuildPageRequest extends BuildFilter {
  readonly limit: number;
  /** A previous page's `nextCursor`; absent for the newest page. */
  readonly cursor?: string | undefined;
}

/** One page of builds, newest first, and the cursor of the next (older) page, if any. */
export interface BuildPage {
  readonly builds: BuildRecord[];
  readonly nextCursor: string | null;
}

/** Which builds retention may take from, and how much at once. */
export interface PruneRequest {
  readonly createdBefore: Date;
  /** It stops before a build that would exceed this many deleted snapshots, but for the first. */
  readonly maxSnapshots: number;
}

/**
 * How many of the default branch's newest commits stay whole, however old: a pull request may be
 * compared with one of them. The CLI names 2,000 ancestors, but one that far back was rarely built.
 */
export const keptDefaultBranchCommits = 100;

/** One platform and target of a branch. */
export interface BranchScope extends BuildScope {
  readonly branch: string;
}

export interface BranchLibraryOptions {
  /**
   * Whether builds of pull requests from the branch count too. A fork may name its branch as the
   * default branch is named, so for that one they do not.
   */
  readonly pullRequests: boolean;
}

/** One story of one platform of a project. */
export interface StoryRef {
  readonly storyId: string;
  readonly variant: string;
  readonly platform: Platform;
}

/** Some of a story's variants on one platform. */
export interface StoryVariants extends Omit<StoryRef, 'variant'> {
  readonly variants: readonly string[];
}

/** Which part of a story's history to read. */
export interface StoryHistoryPage {
  /** Only builds of this target; absent for every target of the platform. */
  readonly target?: string | undefined;
  readonly limit: number;
  /** Only builds with a lower number; absent for the newest. */
  readonly before?: number | undefined;
}

/** A story's snapshot in one build, with that build. */
export interface StoryHistoryRecord {
  readonly build: BuildRecord;
  readonly snapshot: SnapshotRecord;
}

/** `BuildRepository` plus the reads and writes the API's use-cases need. */
export interface ApiBuildRepository extends BuildRepository {
  /**
   * Store a new build with the next number of its project. When the project already has a build
   * under `build.idempotencyKey`, nothing is written and that build is returned instead, so the
   * caller tells a replay by the id (ADR 0027). Throws when the id is taken.
   */
  create(build: NewApiBuild, tally?: SnapshotTally): Promise<BuildRecord>;
  findById(projectId: string, buildId: string): Promise<BuildRecord | null>;
  findBaselineForShas(
    projectId: string,
    scope: BuildScope,
    shas: readonly string[],
  ): Promise<BuildRecord | null>;
  /** A build of any project; the caller authorizes it through its project. */
  findAnyById(buildId: string): Promise<BuildRecord | null>;
  /**
   * One page of a project's builds that match the filter, by number descending (see
   * build-page.ts). A cursor may be of another filter: it only says where to go on. Throws
   * `bad_request` for a limit outside 1..`maxBuildsPageLimit` or a cursor it did not issue.
   */
  listForProject(projectId: string, page: BuildPageRequest): Promise<BuildPage>;
  /**
   * The build of `line` and `scope` that shows how the line looks now, or null: of the builds that
   * can be a baseline (`canBeBaseline`), one of the commit that was built last, and of that
   * commit's the one `resolveBaseline` prefers. A commit counts from its first build, so running an
   * old commit again does not make it the latest (ADR 0056).
   */
  findLatestBaselineOnLine(
    projectId: string,
    scope: BuildScope,
    line: BuildLine,
  ): Promise<BuildRecord | null>;
  /**
   * The builds of `scope` that say how the commit `sha` stands, newest first: the newest of each device
   * and appearance, whether or not it has results, and those it does not replace (`replaces`). The
   * commit's check shows them together (ADR 0056).
   */
  listNewestForSha(projectId: string, scope: BuildScope, sha: string): Promise<BuildRecord[]>;
  /**
   * The newest build that each other platform and target has of the commit of `build`, whether or
   * not it has results, by platform and target, at most `maxBuildSiblings` (ADR 0069).
   */
  listSiblings(build: BuildRecord): Promise<BuildRecord[]>;
  /**
   * The newest build with results that each platform and target has on the branch, newest first,
   * whatever its outcome. One the server gave up on has none.
   */
  listNewestCompletedOnBranch(
    projectId: string,
    branch: string,
    options: BranchLibraryOptions,
  ): Promise<BuildRecord[]>;
  /** The newest `limit` builds with results of a branch, on one platform and target, newest first. */
  listCompletedOnBranch(
    projectId: string,
    scope: BranchScope,
    options: BranchLibraryOptions & { readonly limit: number },
  ): Promise<BuildRecord[]>;
  /**
   * How a pull request or a branch stands: for each platform and target the commit that was built
   * last, and of that the newest build each device and appearance has, as the check shows them (ADR
   * 0056). Newest first. A build the server gave up on counts; one that is still running does not,
   * and neither does a `partial` one, which says nothing about the stories it left out.
   */
  listNewestOnLine(projectId: string, line: NewsLine): Promise<BuildRecord[]>;
  /**
   * The branches of the project's newest `branchesFromBuilds` builds, the one built last first, at
   * most `maxBranches` (recent-branches.ts).
   */
  listRecentBranches(projectId: string): Promise<string[]>;
  /**
   * The newest build with results that makes `build` outdated, or null: a later one that goes on
   * from it (newer-on-line.ts), of a commit that had not been built when `build` was, or of the same
   * commit when it `replaces` that. Running an old commit again outdates nothing.
   */
  findNewerOnLine(build: BuildRecord): Promise<BuildRecord | null>;
  /**
   * The snapshots in the review state `review` that the project's builds after number `after` have of
   * `storyIds`, of every variant, each with its build, the newest build's first, at most `limit`.
   * `unchanged` and `skipped` ones are left out.
   */
  listLaterSnapshots(
    projectId: string,
    after: number,
    storyIds: readonly string[],
    review: ReviewState,
    limit: number,
  ): Promise<StoryHistoryRecord[]>;
  /** Every platform and target that has a baseline on the branch itself, in no set order. */
  listBaselineScopesOnBranch(projectId: string, branch: string): Promise<BuildScope[]>;
  /**
   * Store a build's snapshots and move it out of `in_progress`, in one transaction, only if it
   * still has no results when the transaction runs. False, with nothing written, when it has:
   * another submission got there first. A build that was given up on (`abandon`) takes late results
   * and is no longer abandoned; the check run that said so
   * does not count as the one of its results. Throws, with nothing written, when a snapshot is
   * rejected (such as a duplicate story and variant).
   */
  completeWithResults(
    buildId: string,
    records: readonly SnapshotRecord[],
    completion: BuildCompletion,
  ): Promise<boolean>;
  /**
   * Mark up to `limit` builds that are still `in_progress` and were opened before `openedBefore` as
   * `failed` and abandoned at `at`, with their checks due since then, oldest first, in any project.
   * Answers them as they now are.
   */
  abandon(openedBefore: Date, at: Date, limit: number): Promise<BuildRecord[]>;
  /**
   * Delete the `unchanged` and `skipped` snapshots of old builds, oldest first, set their `prunedAt`
   * to `at` and drop their story details. The rest of a build stays: its row, and every snapshot
   * that is part of a story's history or has a comment. Answers the project id of each build.
   *
   * Never taken from: a build that is `accepted` or waits for a review; the newest build of its
   * line and the line's baseline, unless the whole line is old and the default branch has a baseline;
   * the last `keptDefaultBranchCommits` commits of the default branch; and the baseline of any build
   * that is not old itself (ADR 0060).
   */
  prune(request: PruneRequest, at: Date): Promise<string[]>;
  /**
   * The digest `completeWithResults` stored with the build's results; null while the build is
   * `in_progress`, for a build completed before digests were kept, or for an unknown build.
   */
  findResultsDigest(buildId: string): Promise<string | null>;
  /** Remember the check run created for a completed build, replacing any claim on it. */
  setCheckRunId(buildId: string, checkRunId: number): Promise<void>;
  /** Name the build's story-details document (`storiesHash`), replacing the one it had. */
  setStoriesHash(buildId: string, storiesHash: string): Promise<void>;
  /** Name the build's module list (`modulesHash`), replacing the one it had. */
  setModulesHash(buildId: string, modulesHash: string): Promise<void>;
  /**
   * Claim the creation of the build's check run, so two requests that both see none do not
   * both create one. True when the build has no check run and no claim made at or after
   * `staleBefore` (an older one belongs to a request that died before it stored or released).
   * A claim reads as no check run (`checkRunId: null`).
   */
  claimCheckRun(buildId: string, claimedAt: Date, staleBefore: Date): Promise<boolean>;
  /** Drop the claim made at `claimedAt`, when the check run could not be created. */
  releaseCheckRunClaim(buildId: string, claimedAt: Date): Promise<void>;
  /** Say that the checks of the builds are due since `at`: GitHub is yet to be told of them. */
  setCheckDue(buildIds: readonly string[], at: Date): Promise<void>;
  /** GitHub shows the state read when `checkDueAt` was `seen`: no longer due, unless it changed. */
  clearCheckDue(buildId: string, seen: string): Promise<void>;
  /**
   * At most `limit` builds opened after `openedAfter` whose check has been due since before
   * `dueBefore`, the longest waiting first.
   */
  listDueChecks(dueBefore: Date, openedAfter: Date, limit: number): Promise<BuildRecord[]>;
  listSnapshots(buildId: string): Promise<SnapshotRecord[]>;
  /**
   * The story's snapshots across a project's builds of its platform, every state but
   * `unchanged` and `skipped`, newest build first.
   */
  listStoryHistory(
    projectId: string,
    story: StoryRef,
    page: StoryHistoryPage,
  ): Promise<StoryHistoryRecord[]>;
  /**
   * The snapshots of a story's `variants`, whatever their state, in the last `builds` builds of its
   * platform, newest build first. A build without the story counts, and has none.
   */
  listRecentCaptures(
    projectId: string,
    story: StoryVariants,
    builds: number,
  ): Promise<StoryHistoryRecord[]>;
  findSnapshotById(snapshotId: string): Promise<SnapshotRecord | null>;
  /** The build's snapshots and its review version, read together. */
  readForReview(buildId: string): Promise<BuildReviewRead>;
  /**
   * Write a review decision, the approvals it records or withdraws, and the build's new status
   * and tally in one transaction, only if the build is still at `readVersion`, and move it to
   * the next version. False, with nothing written, when another review committed first; the
   * caller re-reads and decides again.
   */
  commitReview(buildId: string, readVersion: number, commit: ReviewCommit): Promise<boolean>;
}

/** The order `abandon` answers in. */
export function openedFirst(a: Pick<Build, 'createdAt'>, b: Pick<Build, 'createdAt'>): number {
  return Date.parse(a.createdAt) - Date.parse(b.createdAt);
}
