import { z } from 'zod';

import { Build, BuildStatus, BuildTarget, Platform } from './build.ts';
import { ImageHash, Snapshot } from './snapshot.ts';
import { maxInteger } from './text.ts';

/**
 * The fold of a build's snapshots, as `buildStatus` computes it, in wire form. `in_progress`
 * while the build has no results yet: nothing to fold, so every count is 0 and there is no
 * conclusion.
 */
export const BuildStatusSummary = z.object({
  status: z.enum(['in_progress', 'pending', 'accepted', 'denied', 'passed', 'failed']),
  conclusion: z.enum(['success', 'failure']).nullable(),
  pendingCount: z.number().int().nonnegative(),
  deniedCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});
export type BuildStatusSummary = z.infer<typeof BuildStatusSummary>;

const count = z.number().int().nonnegative();

/** How many of a build's snapshots are in each state, for the builds list (plan.md 5.3). */
export const SnapshotCounts = z.object({
  unchanged: count,
  changed: count,
  new: count,
  removed: count,
  unstable: count,
  error: count,
  /** Absent from the answers of a server that predates the state. */
  skipped: count.default(0),
  /**
   * Changed, new and failing stories that are quarantined. They are counted here and not under
   * their state, since they do not hold the check back. Absent as `skipped` is.
   */
  quarantined: count.default(0),
});
export type SnapshotCounts = z.infer<typeof SnapshotCounts>;

/** A build with its derived status and counts: one row of the builds list. */
export const BuildWithSummary = z.object({
  build: Build,
  summary: BuildStatusSummary,
  counts: SnapshotCounts,
});
export type BuildWithSummary = z.infer<typeof BuildWithSummary>;

/** The newest build that another platform or target has of the same commit. */
export const BuildSibling = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  platform: Platform,
  target: BuildTarget,
  device: z.string().min(1),
  status: BuildStatus,
  pendingCount: z.number().int().nonnegative(),
});
export type BuildSibling = z.infer<typeof BuildSibling>;

/** The most siblings a build is answered with. */
export const maxBuildSiblings = 20;

/**
 * `GET /api/builds/:id` response: the build, and the newest completed build of the same pull request
 * (or, without one, the same branch) and platform when that is a later one. A reviewer who followed
 * an old link is sent there. Absent when there is none, or from a server that does not look for one.
 * `checkOutdated` says that GitHub does not show the build's latest state yet, since it could not be
 * told; the server tries again each time the build is read. `siblings` are what the same commit has
 * on other platforms and targets, one still being captured included; absent from an older server.
 */
export const GetBuildResponse = z.object({
  ...BuildWithSummary.shape,
  newerBuild: z.object({ id: z.string().min(1), number: z.number().int().positive() }).optional(),
  checkOutdated: z.boolean().optional(),
  siblings: z.array(BuildSibling).max(maxBuildSiblings).optional(),
});
export type GetBuildResponse = z.infer<typeof GetBuildResponse>;

/** How many builds one page of the builds list holds when the request names no `limit`. */
export const defaultBuildsPageLimit = 50;
/** The largest `limit` a builds list request may ask for. */
export const maxBuildsPageLimit = 100;

/**
 * `GET /api/projects/:id/builds` query. All are optional: with none, the newest
 * `defaultBuildsPageLimit` builds. `cursor` is opaque; send back a page's `nextCursor`, with the
 * same filters. A build is listed when it matches every filter given; `pr` is a pull request's number.
 */
export const ListBuildsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(maxBuildsPageLimit).optional(),
  cursor: z.string().min(1).max(128).optional(),
  branch: z.string().min(1).max(255).optional(),
  platform: Platform.optional(),
  status: BuildStatus.optional(),
  pr: z.coerce.number().int().positive().max(maxInteger).optional(),
});
export type ListBuildsQuery = z.infer<typeof ListBuildsQuery>;

/**
 * `GET /api/projects/:id/builds` response, newest build first. `nextCursor` reads the next,
 * older page; null on the last page. It defaults to null so a body without it still parses.
 */
export const ListBuildsResponse = z.object({
  builds: z.array(BuildWithSummary),
  nextCursor: z.string().min(1).nullable().default(null),
});
export type ListBuildsResponse = z.infer<typeof ListBuildsResponse>;

/**
 * `GET /api/projects/:id/branches` response: the branches of the project's recent builds, the one
 * built last first, for a branch picker. A branch that was not built for long is not in it.
 */
export const ListBranchesResponse = z.object({ branches: z.array(z.string().min(1)) });
export type ListBranchesResponse = z.infer<typeof ListBranchesResponse>;

/** `GET /api/builds/:id/snapshots` response. */
export const ListSnapshotsResponse = z.object({
  snapshots: z.array(Snapshot),
});
export type ListSnapshotsResponse = z.infer<typeof ListSnapshotsResponse>;

/**
 * Why a build has no check run: its org has no GitHub App installation, the server has no
 * GitHub App configured, GitHub failed to create it (the next review or replay tries again), or
 * another request is still creating it (`pending`, as when a retried submission arrives while
 * the first attempt waits on GitHub).
 */
export const CheckRunMissing = z.enum(['no_installation', 'no_github_app', 'failed', 'pending']);
export type CheckRunMissing = z.infer<typeof CheckRunMissing>;

/**
 * `POST /api/builds/:id/results` response: the build's new status and where to review it.
 * `checkRun` is null when there is no check run, and `checkRunMissing` then says why; it is null
 * when there is one, and defaults to null so a body from an older server still parses. `counts` are the
 * build's snapshots by state as the server counts them, which no client can: it knows of quarantine and
 * of what still waits from an earlier build. Absent from an older server.
 */
export const SubmitResultsResponse = z.object({
  build: z.object({ id: z.string().min(1), number: z.number().int().positive() }),
  summary: BuildStatusSummary,
  counts: SnapshotCounts.optional(),
  reviewUrl: z.url(),
  checkRun: z.object({ id: z.number().int().positive() }).nullable(),
  checkRunMissing: CheckRunMissing.nullable().default(null),
});
export type SubmitResultsResponse = z.infer<typeof SubmitResultsResponse>;

/** `PUT /api/images/:hash` response. `stored` is false when the hash already existed. */
export const UploadImageResponse = z.object({
  hash: ImageHash,
  stored: z.boolean(),
});
export type UploadImageResponse = z.infer<typeof UploadImageResponse>;
