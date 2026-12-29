import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  ListQuarantineResponse,
  QuarantinedStory,
  QuarantineRequest,
  QuarantineResponse,
  StoryFlakiness,
} from '@targus/core/browser';

import { getFlakiness, quarantineStory, queryKeys, releaseStory } from '../../api-client/index.ts';
import { applyBuildUpdate, updateSnapshots } from '../build/index.ts';

/** A snapshot of the story that is quarantined or released. */
export interface QuarantineTarget {
  readonly projectId: string;
  readonly buildId: string;
  readonly snapshotId: string;
  readonly storyId: string;
}

/** Why to quarantine a story, and whether in all of its variants. */
export type AskedQuarantine = QuarantineRequest;

/**
 * Quarantines a story as asked, or releases it when that is null, with the variants it was
 * quarantined with. Its build shows the answer at once and is then read again, as after a review.
 */
export function useSetQuarantine(
  target: QuarantineTarget,
  onDone: () => void,
): UseMutationResult<QuarantineResponse, Error, AskedQuarantine | null> {
  const { projectId, buildId, snapshotId, storyId } = target;
  const queryClient = useQueryClient();
  const listKey = queryKeys.quarantine(projectId);
  return useMutation({
    mutationFn: (asked: AskedQuarantine | null) =>
      asked === null ? releaseStory(snapshotId) : quarantineStory(snapshotId, asked),
    onSuccess: (answer) => {
      const quarantine = answer.quarantine ?? undefined;
      const variants = new Set(answer.variants);
      updateSnapshots(queryClient, buildId, (snapshot) =>
        snapshot.storyId === storyId && variants.has(snapshot.variant)
          ? { ...snapshot, quarantine }
          : snapshot,
      );
      void applyBuildUpdate(queryClient, answer);
      if (quarantine === undefined) {
        const { platform } = answer.build;
        const isReleased = (story: QuarantinedStory): boolean =>
          story.platform === platform &&
          story.storyId === storyId &&
          story.variants.some((variant) => variants.has(variant));
        queryClient.setQueryData<ListQuarantineResponse>(
          listKey,
          (list) => list && { stories: list.stories.filter((story) => !isReleased(story)) },
        );
      }
      onDone();
    },
    // After a failure too, since only its answer may have been lost.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
    },
  });
}

/** How steady the story of a snapshot was in recent builds. */
export function useFlakiness(snapshotId: string): UseQueryResult<StoryFlakiness> {
  return useQuery({
    queryKey: queryKeys.flakiness(snapshotId),
    queryFn: () => getFlakiness(snapshotId),
  });
}
