import {
  defaultBuildsPageLimit,
  emptyTally,
  TargusError,
  type Build,
  type BuildSibling,
  type BuildWithSummary,
  type CreateBuildRequest,
  type CreateBuildResponse,
  type GetBuildResponse,
  type ListBranchesResponse,
  type ListBuildsQuery,
  type ListBuildsResponse,
  type ListSnapshotsResponse,
} from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { approvedImages, baselineEntries } from './accepted-images.ts';
import { requireBuildAccess } from './access.service.ts';
import type { AnnounceDeps } from './announce.ts';
import { baselineOf } from './baseline.service.ts';
import { asSeenAt, summaryOf } from './build-lifetime.ts';
import { repairCheck } from './check-repair.ts';
import { reportCheck } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';
import type { OwedDeps } from './owed-reviews.ts';
import type { Principal, Reviewer } from './principal.ts';
import { requireProject } from './project-access.service.ts';
import { quarantineOf, storyKey } from './quarantine.ts';
import { recountIfWrong } from './recount.ts';
import { withoutThumbnail } from './thumbnail.service.ts';

/** Read a build of `project`, or `not_found` (also when it belongs to another project). */
export async function requireBuild(
  deps: Pick<ServiceDeps, 'builds'>,
  project: Project,
  buildId: string,
): Promise<BuildRecord> {
  const build = await deps.builds.findById(project.id, buildId);
  if (build === null) throw new TargusError('not_found', `no build ${buildId}`);
  return build;
}

/** How many differing pixels an unchanged story of `project` may have (ADR 0055). */
export function maxDiffPixelsOf(deps: Pick<ServiceDeps, 'config'>, project: Project): number {
  return project.maxDiffPixels ?? deps.config.maxDiffPixels;
}

/** The fields of a stored build that a replay under its idempotency key must repeat. */
const replayedFields = [
  'sha',
  'branch',
  'prNumber',
  'mergeBaseSha',
  'trigger',
  'device',
  'appearance',
  'platform',
  'target',
  'runtime',
  'pixelRatio',
] as const;

/** `build` was opened under the idempotency key of `request`, which must ask for the same build. */
function refuseAnotherBuild(build: BuildRecord, request: CreateBuildRequest): void {
  const differs = replayedFields.filter((field) => build[field] !== request[field]);
  if (differs.length === 0) return;
  throw new TargusError(
    'conflict',
    `this idempotency key already opened build ${build.id} with another ` +
      `${differs.join(', ')}: send a new key for a new build`,
  );
}

/**
 * The build `request` opens: a new `in_progress` one, or the build the project already opened
 * under its `idempotencyKey`, in which case it must be the same build (ADR 0027).
 */
async function openBuild(
  deps: Pick<ServiceDeps, 'builds' | 'ids'>,
  project: Project,
  request: CreateBuildRequest,
  now: Date,
): Promise<BuildRecord> {
  const baseline = await baselineOf(deps, project, request);
  const id = deps.ids.next();
  const build = await deps.builds.create(
    {
      id,
      projectId: project.id,
      sha: request.sha,
      branch: request.branch,
      prNumber: request.prNumber,
      mergeBaseSha: request.mergeBaseSha,
      baselineBuildId: baseline?.id ?? null,
      trigger: request.trigger,
      device: request.device,
      appearance: request.appearance,
      platform: request.platform,
      target: request.target,
      runtime: request.runtime,
      ciUrl: request.ciUrl,
      cliVersion: request.cliVersion,
      pixelRatio: request.pixelRatio,
      notMeasured: request.notMeasured,
      status: 'in_progress',
      createdAt: now.toISOString(),
      completedAt: null,
      checkRunId: null,
      partial: false,
      firstBuild: false,
      abandonedAt: null,
      prunedAt: null,
      idempotencyKey: request.idempotencyKey ?? null,
    },
    emptyTally,
  );
  if (build.id !== id) refuseAnotherBuild(build, request);
  return build;
}

/**
 * A CLI from before `cliVersion` cannot read the answer (ADR 0055). It prints what the server refuses
 * it with, and no build is left waiting for its results.
 */
function requireVersion({ cliVersion }: CreateBuildRequest): void {
  if (cliVersion !== null) return;
  throw new TargusError('bad_request', 'this targus server needs a newer @targus/cli: upgrade it');
}

type CreateBuildDeps = Pick<
  ServiceDeps,
  'approvals' | 'builds' | 'clock' | 'config' | 'github' | 'ids' | 'images' | 'log'
>;

/**
 * `POST /api/builds`: open a build. Resolves the baseline (plan.md section 6, rule 1), says which
 * build and commit it is, returns its accepted images, the approved images to compare a changed
 * capture with, the images and thumbnails the CLI still has to upload and the number of pixels an
 * unchanged story may differ by, which the CLI must judge with (ADR 0028), and stores the build as
 * `in_progress` until results arrive.
 * "Still has to upload" is per project: an image only another tenant sent is asked for again,
 * so the answer never says what other tenants hold. The commit's check says "Capturing" from here on. A replay under the same idempotency key answers
 * for the build it opened, with that build's baseline and the hashes still missing now (ADR 0027).
 */
export async function createBuild(
  deps: CreateBuildDeps,
  project: Project,
  request: CreateBuildRequest,
): Promise<CreateBuildResponse> {
  requireVersion(request);
  const now = deps.clock.now();
  const build = await openBuild(deps, project, request, now);
  const { baselineBuildId } = build;
  const baseline =
    baselineBuildId === null ? null : await deps.builds.findById(project.id, baselineBuildId);
  const baselines =
    baselineBuildId === null
      ? []
      : baselineEntries(await deps.builds.listSnapshots(baselineBuildId));
  const approved = await approvedImages(deps, project.id, request.snapshots, baselines);

  const hashes = [...new Set(request.snapshots.map((snapshot) => snapshot.imageHash))];
  const compared = [...baselines, ...approved].map((entry) => entry.imageHash);
  // Before asking what is missing: an image that is in use from here on is not deleted as unused
  // after it was found to be there.
  await deps.images.touch([...hashes, ...compared], now);
  const missing = await deps.images.notUploadedBy(project.id, hashes);
  const missingThumbnails = await withoutThumbnail(deps, project, {
    snapshots: request.snapshots,
    missing,
    compared,
  });
  if (build.status === 'in_progress') await reportCheck(deps, project, build);
  return {
    build: { id: build.id, number: build.number },
    baselineBuildId,
    baselineBuild: baseline === null ? null : { number: baseline.number, sha: baseline.sha },
    baselines,
    approvedImages: approved,
    missingImageHashes: missing,
    missingThumbnails,
    maxDiffPixels: maxDiffPixelsOf(deps, project),
  };
}

/** The wire `Build`, without the storage-only tally, document hashes and due check. */
function toWireBuild(record: BuildRecord): Build {
  return {
    id: record.id,
    projectId: record.projectId,
    number: record.number,
    sha: record.sha,
    branch: record.branch,
    prNumber: record.prNumber,
    mergeBaseSha: record.mergeBaseSha,
    baselineBuildId: record.baselineBuildId,
    trigger: record.trigger,
    device: record.device,
    appearance: record.appearance,
    platform: record.platform,
    target: record.target,
    runtime: record.runtime,
    ciUrl: record.ciUrl,
    cliVersion: record.cliVersion,
    pixelRatio: record.pixelRatio,
    notMeasured: record.notMeasured,
    status: record.status,
    createdAt: record.createdAt,
    completedAt: record.completedAt,
    checkRunId: record.checkRunId,
    partial: record.partial,
    firstBuild: record.firstBuild,
    abandonedAt: record.abandonedAt,
    prunedAt: record.prunedAt,
  };
}

/** A build as the API returns it: the build, its status summary and its snapshot counts. */
export function withSummary(build: BuildRecord): BuildWithSummary {
  return { build: toWireBuild(build), summary: summaryOf(build), counts: build.tally.counts };
}

type ReadDeps = Pick<
  ServiceDeps,
  'builds' | 'clock' | 'github' | 'log' | 'memberships' | 'projects'
>;

/** What the page of another build of the commit shows of `build`. */
function toSibling(build: BuildRecord): BuildSibling {
  const { id, number, platform, target, device, status } = build;
  const { pendingCount } = summaryOf(build);
  return { id, number, platform, target, device, status, pendingCount };
}

/**
 * `GET /api/builds/:id`, for the CLI's project token or a reviewer of the project's org, with the
 * build that makes it outdated, if there is one, and the others of its commit. Reading a build is
 * also when its check is sent again, if GitHub could not be told of it before (ADR 0059).
 */
export async function getBuild(
  deps: ReadDeps & OwedDeps,
  principal: Principal,
  buildId: string,
): Promise<GetBuildResponse> {
  const { build: found, project } = await requireBuildAccess(deps, principal, buildId);
  const build = await repairCheck(deps, project, found);
  const [newer, siblings] = await Promise.all([
    deps.builds.findNewerOnLine(build),
    deps.builds.listSiblings(build),
  ]);
  const now = deps.clock.now();
  return {
    ...withSummary(asSeenAt(build, now)),
    ...(newer === null ? {} : { newerBuild: { id: newer.id, number: newer.number } }),
    checkOutdated: build.checkDueAt !== null,
    siblings: siblings.map((other) => toSibling(asSeenAt(other, now))),
  };
}

/** `GET /api/builds/:id/snapshots`, each with its story's quarantine as it is now. */
export async function listSnapshots(
  deps: ReadDeps & AnnounceDeps & Pick<ServiceDeps, 'defer'>,
  principal: Principal,
  buildId: string,
): Promise<ListSnapshotsResponse> {
  const { build, project } = await requireBuildAccess(deps, principal, buildId);
  const [snapshots, quarantined] = await Promise.all([
    deps.builds.listSnapshots(build.id),
    quarantineOf(deps, build),
  ]);
  await recountIfWrong(deps, project, build, snapshots, quarantined);
  return {
    snapshots: snapshots.map((snapshot) => {
      const quarantine = quarantined.get(storyKey(snapshot));
      return quarantine === undefined ? snapshot : { ...snapshot, quarantine };
    }),
  };
}

/**
 * `GET /api/projects/:id/builds`: one page of the builds that match the query's filters, newest
 * first, each with its summary, and the cursor of the next page. With no query, the newest
 * `defaultBuildsPageLimit` builds.
 */
export async function listBuilds(
  deps: ReadDeps,
  reviewer: Reviewer,
  projectId: string,
  query: ListBuildsQuery = {},
): Promise<ListBuildsResponse> {
  const project = await requireProject(deps, reviewer, projectId);
  const { limit = defaultBuildsPageLimit, pr: prNumber, ...rest } = query;
  const page = await deps.builds.listForProject(project.id, { ...rest, limit, prNumber });
  const now = deps.clock.now();
  const builds = page.builds.map((build) => withSummary(asSeenAt(build, now)));
  return { builds, nextCursor: page.nextCursor };
}

/** `GET /api/projects/:id/branches`: the branches built lately, for a branch picker. */
export async function listBranches(
  deps: ReadDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<ListBranchesResponse> {
  const project = await requireProject(deps, reviewer, projectId);
  return { branches: await deps.builds.listRecentBranches(project.id) };
}
