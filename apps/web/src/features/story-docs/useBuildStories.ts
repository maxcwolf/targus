import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { BuildStories } from '@targus/core/browser';

import { getBuildStories, queryKeys } from '../../api-client/index.ts';

/**
 * What a build knows of its stories, null when it knows nothing. It is one document for all of them,
 * asked for once: a build has it before its results are in, and it does not change.
 */
export function useBuildStories(buildId: string): UseQueryResult<BuildStories | null> {
  return useQuery({
    queryKey: queryKeys.buildStories(buildId),
    queryFn: () => getBuildStories(buildId),
    staleTime: Infinity,
  });
}
