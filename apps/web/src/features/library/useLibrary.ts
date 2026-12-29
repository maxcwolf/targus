import {
  keepPreviousData,
  queryOptions,
  useQuery,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { GetLibraryQuery, GetLibraryResponse } from '@targus/core/browser';

import { getLibrary, queryKeys, uploadPollInterval } from '../../api-client/index.ts';
import type { LibraryPlace } from './LibraryLink.tsx';

/** The part of a place that says which library it is in. */
type Named = {
  readonly [Key in 'platform' | 'target' | 'branch' | 'build' | 'basis']?:
    LibraryPlace[Key] | undefined;
};

/**
 * What to ask the API for at a place of the library. The default branch is asked for by leaving it
 * out: its library is what is accepted there, not what its newest build captured.
 */
export function libraryQuery(
  { platform, target, branch, build, basis }: Named,
  defaultBranch: string | undefined,
): GetLibraryQuery {
  if (build !== undefined) return basis === undefined ? { build } : { build, basis };
  return {
    ...(platform === undefined ? {} : { platform }),
    ...(target === undefined ? {} : { target }),
    ...(branch === undefined || branch === defaultBranch ? {} : { branch }),
  };
}

export function libraryOptions(projectId: string, query: GetLibraryQuery) {
  return queryOptions({
    queryKey: queryKeys.library(projectId, query),
    queryFn: () => getLibrary(projectId, query),
  });
}

/** The library at a place. A named branch may be the default one, so it waits to know which that is. */
export function useLibrary(
  place: LibraryPlace,
  defaultBranch: string | undefined,
): UseQueryResult<GetLibraryResponse> {
  return useQuery({
    ...libraryOptions(place.projectId, libraryQuery(place, defaultBranch)),
    enabled: place.branch === undefined || defaultBranch !== undefined,
    // Another platform, branch or build keeps the page, and the place in the sidebar, until the answer.
    placeholderData: keepPreviousData,
    // A build that was linked to while it runs has no stories yet.
    refetchInterval: ({ state }) =>
      uploadPollInterval(state.data?.build ? [state.data.build] : [], state.dataUpdatedAt),
  });
}
