import { emptyTally } from '@targus/core/browser';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { queryKeys } from '../../api-client/index.ts';
import { prBuild, project } from '../../test/fixtures.ts';
import { applyBuildUpdate } from './cache.ts';

describe('applyBuildUpdate', () => {
  it('refreshes what else shows the decision: the build lists and the history of each story', async () => {
    const queryClient = new QueryClient();
    const stale = [
      queryKeys.snapshots(prBuild.id),
      queryKeys.builds(project.id),
      queryKeys.storyHistory(project.id, 'button--primary', 'default', 'ios'),
    ];
    const kept = [queryKeys.library(project.id), queryKeys.builds('another-project')];
    for (const key of [...stale, ...kept]) queryClient.setQueryData(key, {});

    await applyBuildUpdate(queryClient, {
      build: prBuild,
      summary: {
        status: 'pending',
        conclusion: null,
        pendingCount: 1,
        deniedCount: 0,
        errorCount: 0,
      },
      counts: { ...emptyTally.counts, changed: 1 },
    });

    const isStale = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated;
    expect(stale.map(isStale)).toEqual([true, true, true]);
    expect(kept.map(isStale)).toEqual([false, false]);
  });
});
