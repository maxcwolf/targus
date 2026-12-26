import type { QueryClient } from '@tanstack/react-query';
import type { BuildWithSummary, GetBuildResponse } from '@targus/core/browser';

import { queryKeys } from '../../api-client/index.ts';

/**
 * After a review decision: store the build the API answered with (synchronously, so the page
 * shows it at once), and start refetching the lists that show it (its snapshots and the project's
 * builds, with the story histories under their key). The returned promise settles when those
 * refetches do.
 */
export function applyBuildUpdate(
  queryClient: QueryClient,
  update: BuildWithSummary,
): Promise<void> {
  const { build } = update;
  queryClient.setQueryData<GetBuildResponse>(queryKeys.build(build.id), (cached) => ({
    ...cached,
    build,
    summary: update.summary,
    counts: update.counts,
  }));
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.snapshots(build.id), exact: true }),
    queryClient.invalidateQueries({ queryKey: queryKeys.builds(build.projectId) }),
  ]).then(() => undefined);
}

/** After a decision that failed: start reading the build and its snapshots again, as they now are. */
export function refetchBuild(queryClient: QueryClient, buildId: string): void {
  // The key of the build is the start of its snapshots' key too.
  void queryClient.invalidateQueries({ queryKey: queryKeys.build(buildId) });
}
