import type { QueryKey } from '@tanstack/react-query';
import type { GetLibraryQuery } from '@targus/core/browser';

import type { StoryRef } from './projects.ts';

/** Every TanStack Query key in the app, so invalidation and `setQueryData` agree on them. */
export const queryKeys = {
  me: ['me'],
  projects: ['projects'],
  /** Everything about one project is under this. */
  project: (projectId: string) => ['projects', projectId],
  projectSettings: (projectId: string) => ['projects', projectId, 'settings'],
  projectTokens: (projectId: string) => ['projects', projectId, 'tokens'],
  notifications: (projectId: string) => ['projects', projectId, 'notifications'],
  commentAccess: (projectId: string) => ['projects', projectId, 'comment-access'],
  quarantine: (projectId: string) => ['projects', projectId, 'quarantine'],
  builds: (projectId: string) => ['projects', projectId, 'builds'],
  /** Per question asked; what is left out of it is the server's pick (ADR 0036). */
  library: (projectId: string, query: GetLibraryQuery = {}) => [
    'projects',
    projectId,
    'library',
    query,
  ],
  /** The published Storybook of a commit, else of a branch; `null` for what was not said. */
  storybook: (projectId: string, sha: string | null, branch: string | null) => [
    'projects',
    projectId,
    'storybook',
    sha,
    branch,
  ],
  /** `null` while there is no Storybook to read the index of. */
  storybookIndex: (storybookId: string | null) => ['storybooks', storybookId, 'index'],
  installations: ['installations'],
  installationRepos: (installationId: number, search: string) => [
    'installations',
    installationId,
    'repos',
    search,
  ],
  /** Under `builds(projectId)`, so whatever refreshes the project's builds refreshes it too. */
  storyHistory: (projectId: string, { platform, target, storyId, variant }: StoryRef) => [
    'projects',
    projectId,
    'builds',
    'history',
    platform,
    target,
    storyId,
    variant,
  ],
  /** Every build that was opened, each with its snapshots. */
  openedBuilds: ['builds'],
  build: (buildId: string) => ['builds', buildId],
  snapshots: (buildId: string) => ['builds', buildId, 'snapshots'],
  /** Not under `build`: a review, which refreshes that, leaves this large document as it is. */
  buildStories: (buildId: string) => ['build-stories', buildId],
  /** How many comments the build's snapshots have; the threads of each are under it. */
  comments: (buildId: string) => ['builds', buildId, 'comments'],
  threads: (buildId: string, snapshotId: string) => ['builds', buildId, 'comments', snapshotId],
  flakiness: (snapshotId: string) => ['flakiness', snapshotId],
} as const;

/** Whether it is the key of the comment counts of a build, or of the threads of a snapshot. */
export function isCommentsKey(queryKey: QueryKey): boolean {
  return queryKey[0] === 'builds' && queryKey[2] === 'comments';
}
