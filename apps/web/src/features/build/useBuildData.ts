import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type GetBuildResponse,
  isCountedRight,
  type ProjectSummary,
  type Snapshot,
  tallySnapshots,
} from '@targus/core/browser';
import { useEffect, useMemo } from 'react';

import { getBuild, listSnapshots, queryKeys, uploadPollInterval } from '../../api-client/index.ts';
import { type CommentCounts, useCommentCounts, withCommentCounts } from '../comments/index.ts';
import { useProjects } from '../projects/index.ts';
import { defaultVariantFirst, withSiblingTitles } from './stories.ts';

export interface LoadedBuildData {
  readonly build: GetBuildResponse;
  readonly snapshots: readonly Snapshot[];
  /** The build has just finished uploading, and its snapshots are on their way. */
  readonly snapshotsLoading: boolean;
  /** How many comments the snapshots have; until that is known none seems to have any. */
  readonly comments: CommentCounts;
  /** Undefined only if the project list does not include the build's project. */
  readonly project: ProjectSummary | undefined;
  /** A failed refetch of data already on screen: the page stays and says so. */
  readonly refetchError: Error | null;
}

export type BuildData =
  | { readonly status: 'pending' }
  | { readonly status: 'error'; readonly error: Error }
  | ({ readonly status: 'success' } & LoadedBuildData);

const none: readonly Snapshot[] = [];

/**
 * How long to wait before reading a finished build again: the API then tries GitHub again, and says
 * how the other builds of the commit have come along.
 */
const waitingRetryMs = 30_000;

/** Another device is still being captured for the commit, or the build's check is behind. */
const isWaiting = ({ checkOutdated, siblings = [] }: GetBuildResponse): boolean =>
  checkOutdated === true || siblings.some(({ status }) => status === 'in_progress');

/** The build, read again for as long as it is uploading, or something about it is on its way. */
function useBuild(buildId: string) {
  return useQuery({
    queryKey: queryKeys.build(buildId),
    queryFn: () => getBuild(buildId),
    refetchInterval: ({ state: { data, dataUpdatedAt } }) => {
      if (data === undefined) return false;
      const forResults = uploadPollInterval([data.build], dataUpdatedAt);
      return forResults === false && isWaiting(data) ? waitingRetryMs : forResults;
    },
  });
}

/**
 * The build's snapshots. They all arrive at once, when the build finishes, so there is nothing to
 * read before that; `enabled` turning true then reads them.
 */
function useSnapshots(buildId: string, uploading: boolean) {
  const query = useQuery({
    queryKey: queryKeys.snapshots(buildId),
    queryFn: () => listSnapshots(buildId),
    enabled: !uploading,
  });
  const stored = uploading ? none : query.data?.snapshots;
  const snapshots = useMemo(
    () => stored && defaultVariantFirst(withSiblingTitles(stored)),
    [stored],
  );
  return { snapshots, error: query.error, loading: query.isFetching && snapshots?.length === 0 };
}

/**
 * Reads the build again when it was counted before a story was quarantined or released. The API
 * counts it anew when its snapshots are read (ADR 0061), which is at the same time as the build.
 */
function useRightCounts(
  build: GetBuildResponse | undefined,
  snapshots: readonly Snapshot[] | undefined,
): void {
  const queryClient = useQueryClient();
  const buildId = build?.build.id;
  const isWrong =
    build !== undefined &&
    snapshots !== undefined &&
    !isCountedRight(
      { counts: build.counts, ...build.summary },
      tallySnapshots(snapshots, ({ quarantine }) => quarantine !== undefined),
    );
  useEffect(() => {
    if (!isWrong || buildId === undefined) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.build(buildId), exact: true });
  }, [queryClient, buildId, isWrong]);
}

/**
 * Everything the build and snapshot pages need: the build, its snapshots and its project. An
 * error replaces the page only while there is nothing to show; once all three have loaded, a
 * failed refetch keeps the cached data and is reported as `refetchError`.
 */
export function useBuildData(buildId: string): BuildData {
  const build = useBuild(buildId);
  const uploading = build.data?.build.status === 'in_progress';
  const { snapshots: stored, ...snapshotsQuery } = useSnapshots(buildId, uploading);
  useRightCounts(build.data, stored);
  const comments = useCommentCounts(buildId, uploading);
  const { counts } = comments;
  const snapshots = useMemo(() => stored && withCommentCounts(stored, counts), [stored, counts]);
  const projects = useProjects();

  const error = build.error ?? snapshotsQuery.error ?? projects.error;
  if (!build.data || !snapshots || !projects.data) {
    return error ? { status: 'error', error } : { status: 'pending' };
  }
  const projectId = build.data.build.projectId;
  return {
    status: 'success',
    build: build.data,
    snapshots,
    snapshotsLoading: snapshotsQuery.loading,
    comments,
    project: projects.data.projects.find((project) => project.id === projectId),
    // The review goes on without the comments.
    refetchError: error ?? comments.error,
  };
}
