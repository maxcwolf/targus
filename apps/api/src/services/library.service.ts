import {
  libraryStories,
  Platform,
  TargusError,
  type GetLibraryQuery,
  type GetLibraryResponse,
} from '@targus/core';

import { requireProjectAccess } from './access.service.ts';
import { withSummary } from './build.service.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';

type LibraryDeps = Pick<
  ServiceDeps,
  'builds' | 'clock' | 'github' | 'log' | 'memberships' | 'projects'
>;

/**
 * `GET /api/projects/:id/library`: every story of one platform and target of the project as it
 * currently looks on the default branch, which is the accepted images of the latest baseline there
 * (ADR 0036, ADR 0056). The platform is the query's, else the first in `Platform` order that has
 * one; the target is the query's, else the platform's first, no target before any other. Until one
 * exists the library is empty rather than an error: a new project, or a new platform of one,
 * simply has nothing accepted yet.
 */
export async function getLibrary(
  deps: LibraryDeps,
  reviewer: Reviewer,
  projectId: string,
  query: GetLibraryQuery = {},
): Promise<GetLibraryResponse> {
  const project = await deps.projects.findById(projectId);
  if (project === null) throw new TargusError('not_found', `no project ${projectId}`);
  await requireProjectAccess(deps, { kind: 'reviewer', reviewer }, project);
  const branch = project.defaultBranch;
  const scopes = await deps.builds.listBaselineScopesOnBranch(project.id, branch);
  const platforms = Platform.options.filter((p) => scopes.some((s) => s.platform === p));
  const platform = query.platform ?? platforms[0] ?? null;
  const targets = scopes.filter((s) => s.platform === platform).map((s) => s.target);
  targets.sort();
  const target = query.target ?? targets[0] ?? '';
  const shown = { platform, platforms, target, targets };
  const build =
    platform === null
      ? null
      : await deps.builds.findLatestBaselineOnLine(
          project.id,
          { platform, target },
          { branch, prNumber: null },
        );
  if (build === null) return { ...shown, build: null, stories: [] };
  const snapshots = await deps.builds.listSnapshots(build.id);
  return { ...shown, build: withSummary(build).build, stories: libraryStories(snapshots) };
}
