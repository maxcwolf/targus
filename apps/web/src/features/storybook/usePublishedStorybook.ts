import { keepPreviousData, skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { GetStorybookQuery, GetStorybookResponse, StorybookIndex } from '@targus/core/browser';

import { getStorybook, getStorybookIndex, queryKeys } from '../../api-client/index.ts';
import { useFeature } from '../auth/index.ts';

/** A published Storybook, and the link its files are read by. */
export type PublishedStorybook = NonNullable<GetStorybookResponse['storybook']>;

/** One entry of its sidebar: a story, or a page of docs. */
export type StorybookEntry = StorybookIndex['entries'][string];

export type StorybookLookup =
  /** The server has the feature off (ADR 0048). */
  | { readonly status: 'off' }
  | { readonly status: 'loading' }
  /** Nobody has published one for the commit or its branch. */
  | { readonly status: 'none' }
  | { readonly status: 'error'; readonly error: Error }
  | {
      readonly status: 'ready';
      readonly storybook: PublishedStorybook;
      /** When the server gave this link to its files, in milliseconds since the epoch. */
      readonly checkedAt: number;
      readonly entries: readonly StorybookEntry[];
    };

/**
 * A link works for four to eight hours. Asking again every hour, and on coming back to the tab
 * after one, means that the link in use always has hours left.
 */
export const linkRefreshMs = 60 * 60 * 1000;

/** What is known so far, from the answers to the two questions. */
function lookup(
  found: UseQueryResult<GetStorybookResponse>,
  index: UseQueryResult<StorybookIndex>,
): StorybookLookup {
  const error = found.isLoadingError ? found.error : index.isLoadingError ? index.error : null;
  if (error !== null) return { status: 'error', error };
  if (found.data === undefined) return { status: 'loading' };
  const { storybook } = found.data;
  if (storybook === null) return { status: 'none' };
  if (index.data === undefined) return { status: 'loading' };
  const entries = Object.values(index.data.entries);
  return { status: 'ready', storybook, checkedAt: found.dataUpdatedAt, entries };
}

/** Whether there is a Storybook to ask for: the API needs its commit or its branch. */
export const isNamed = ({ sha, branch }: GetStorybookQuery): boolean =>
  sha !== undefined || branch !== undefined;

/**
 * The Storybook of the commit, else the newest of the branch, and what is in it. Loading for as long as
 * neither is known.
 */
export function usePublishedStorybook(
  projectId: string,
  { sha, branch }: GetStorybookQuery,
): StorybookLookup {
  const isOn = useFeature('publishedStorybook');
  const found = useQuery({
    queryKey: queryKeys.storybook(projectId, sha ?? null, branch ?? null),
    queryFn: () => getStorybook(projectId, { sha, branch }),
    enabled: isOn && isNamed({ sha, branch }),
    staleTime: linkRefreshMs,
    refetchInterval: linkRefreshMs,
    placeholderData: keepPreviousData,
  });
  const storybook = found.data?.storybook ?? null;
  const index = useQuery({
    queryKey: queryKeys.storybookIndex(storybook?.id ?? null),
    // Without a Storybook there is nothing to ask, and `skipToken` sees to it.
    queryFn: storybook === null ? skipToken : () => getStorybookIndex(storybook.baseUrl),
    // The files of a Storybook never change.
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  return isOn ? lookup(found, index) : { status: 'off' };
}
