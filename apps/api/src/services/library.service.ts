import {
  capturedStories,
  libraryStories,
  Platform,
  type Build,
  type BuildScope,
  type GetLibraryQuery,
  type GetLibraryResponse,
  type LibraryBasis,
} from '@targus/core';

import type { BranchLibraryOptions, BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { requireBuild, withSummary } from './build.service.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import { requireProject } from './project-access.service.ts';

type LibraryDeps = Pick<
  ServiceDeps,
  'builds' | 'clock' | 'github' | 'log' | 'memberships' | 'projects'
>;

type ShownScope = Pick<GetLibraryResponse, 'platform' | 'platforms' | 'target' | 'targets'>;

/** What the library is read from, before its stories are. */
interface LibrarySource extends ShownScope, Pick<GetLibraryResponse, 'basis'> {
  readonly build: BuildRecord | null;
}

/**
 * Which of `scopes` to show: the platform asked for, else the first in `Platform` order that is
 * there, and the target asked for, else the platform's first, no target before any other.
 */
function pickScope(
  scopes: readonly BuildScope[],
  asked: Pick<GetLibraryQuery, 'platform' | 'target'>,
): ShownScope {
  const platforms = Platform.options.filter((p) => scopes.some((s) => s.platform === p));
  const platform = asked.platform ?? platforms[0] ?? null;
  const ofPlatform = scopes.filter((s) => s.platform === platform);
  const targets = [...new Set(ofPlatform.map((s) => s.target))].sort();
  return { platform, platforms, target: asked.target ?? targets[0] ?? '', targets };
}

/** The accepted images of the latest baseline on the default branch (ADR 0036, ADR 0056). */
async function acceptedLibrary(
  deps: LibraryDeps,
  project: Project,
  query: GetLibraryQuery,
): Promise<LibrarySource> {
  const branch = project.defaultBranch;
  const scopes = await deps.builds.listBaselineScopesOnBranch(project.id, branch);
  const shown = pickScope(scopes, query);
  const { platform, target } = shown;
  const line = { branch, prNumber: null };
  const build =
    platform === null
      ? null
      : await deps.builds.findLatestBaselineOnLine(project.id, { platform, target }, line);
  return { basis: 'accepted', ...shown, build };
}

/**
 * Which builds are of `branch`. A pull request from a fork's `main` is not the default branch; one
 * from any other branch is what that branch looks like.
 */
const buildsOf = (project: Project, branch: string): BranchLibraryOptions => ({
  pullRequests: branch !== project.defaultBranch,
});

/** The newest build with results of each platform and target of `branch`. */
function newestBuilds(
  deps: LibraryDeps,
  project: Project,
  branch: string,
): Promise<readonly BuildRecord[]> {
  return deps.builds.listNewestCompletedOnBranch(project.id, branch, buildsOf(project, branch));
}

/** What the newest build of a branch captured. */
async function branchLibrary(
  deps: LibraryDeps,
  project: Project,
  branch: string,
  query: GetLibraryQuery,
): Promise<LibrarySource> {
  const builds = await newestBuilds(deps, project, branch);
  const shown = pickScope(builds, query);
  const isShown = (b: BuildScope) => b.platform === shown.platform && b.target === shown.target;
  return { basis: 'captured', ...shown, build: builds.find(isShown) ?? null };
}

/**
 * What one build captured, or what is accepted as of it, and the platforms and targets of its branch
 * to go on to.
 */
async function buildLibrary(
  deps: LibraryDeps,
  project: Project,
  buildId: string,
  basis: LibraryBasis = 'captured',
): Promise<LibrarySource> {
  const build = await requireBuild(deps, project, buildId);
  const builds = await newestBuilds(deps, project, build.branch);
  return { basis, ...pickScope([build, ...builds], build), build };
}

function readSource(
  deps: LibraryDeps,
  project: Project,
  query: GetLibraryQuery,
): Promise<LibrarySource> {
  if (query.build !== undefined) return buildLibrary(deps, project, query.build, query.basis);
  if (query.branch !== undefined) return branchLibrary(deps, project, query.branch, query);
  return acceptedLibrary(deps, project, query);
}

/** How many of a branch's builds there are to pick from; older ones are in the builds list. */
const pickableBuilds = 20;

/** The newest builds of the platform and target on screen. */
async function buildsToPick(
  deps: LibraryDeps,
  project: Project,
  branch: string,
  { platform, target }: ShownScope,
): Promise<Build[]> {
  if (platform === null) return [];
  const options = { ...buildsOf(project, branch), limit: pickableBuilds };
  const scope = { branch, platform, target };
  const builds = await deps.builds.listCompletedOnBranch(project.id, scope, options);
  return builds.map((build) => withSummary(build).build);
}

/**
 * `GET /api/projects/:id/library`: every story of one platform and target of the project, as it
 * currently looks on the default branch, or as a branch or a build captured it. Without a build to
 * show the library is empty rather than an error: a new project, or a new platform of one, simply
 * has nothing accepted yet. A build that is not there is `not_found`, for somebody named it.
 */
export async function getLibrary(
  deps: LibraryDeps,
  reviewer: Reviewer,
  projectId: string,
  query: GetLibraryQuery = {},
): Promise<GetLibraryResponse> {
  const project = await requireProject(deps, reviewer, projectId);
  const [{ build, ...source }, branches] = await Promise.all([
    readSource(deps, project, query),
    deps.builds.listRecentBranches(project.id),
  ]);
  const branch = build?.branch ?? query.branch ?? project.defaultBranch;
  const [builds, snapshots] = await Promise.all([
    buildsToPick(deps, project, branch, source),
    build === null ? [] : deps.builds.listSnapshots(build.id),
  ]);
  const storiesOf = source.basis === 'accepted' ? libraryStories : capturedStories;
  const shown = build === null ? null : withSummary(build).build;
  return { ...source, build: shown, stories: storiesOf(snapshots), builds, branches };
}
