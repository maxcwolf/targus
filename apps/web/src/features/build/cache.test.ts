import { emptyTally } from '@targus/core/browser';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import type { BuildWithSummary } from '@targus/core/browser';

import { queryKeys } from '../../api-client/index.ts';
import { prBuild, project } from '../../test/fixtures.ts';
import { applyBuildUpdate } from './cache.ts';

/** The build as the API answers with `pendingCount` changes left to review. */
const withPending = (pendingCount: number): BuildWithSummary => ({
  build: prBuild,
  summary: { status: 'pending', conclusion: null, pendingCount, deniedCount: 0, errorCount: 0 },
  counts: { ...emptyTally.counts, changed: 3 },
});

describe('applyBuildUpdate', () => {
  it('refreshes what else shows it: the lists, the histories and the other opened builds', async () => {
    const queryClient = new QueryClient();
    const stale = [
      queryKeys.build(prBuild.id),
      queryKeys.snapshots(prBuild.id),
      queryKeys.build('later-build'),
      queryKeys.snapshots('later-build'),
      queryKeys.builds(project.id),
      queryKeys.storyHistory(project.id, {
        storyId: 'button--primary',
        variant: 'default',
        platform: 'ios',
        target: '',
      }),
    ];
    const kept = [queryKeys.library(project.id), queryKeys.builds('another-project')];
    for (const key of [...stale, ...kept]) queryClient.setQueryData(key, {});

    await applyBuildUpdate(queryClient, withPending(1));

    const isStale = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated;
    expect(stale.map(isStale)).toEqual(stale.map(() => true));
    expect(kept.map(isStale)).toEqual([false, false]);
  });

  it('ends on what the API has when two answers arrive in the wrong order', async () => {
    const queryClient = new QueryClient();
    const queryKey = queryKeys.build(prBuild.id);
    const queryFn = () => Promise.resolve(withPending(0));
    queryClient.setQueryData(queryKey, withPending(2));
    const onScreen = new QueryObserver(queryClient, { queryKey, queryFn, staleTime: Infinity });
    const unsubscribe = onScreen.subscribe(() => undefined);

    const both = applyBuildUpdate(queryClient, withPending(0));
    const firstOnly = applyBuildUpdate(queryClient, withPending(1));
    await Promise.all([both, firstOnly]);

    expect(queryClient.getQueryData(queryKey)).toEqual(withPending(0));
    unsubscribe();
  });
});
