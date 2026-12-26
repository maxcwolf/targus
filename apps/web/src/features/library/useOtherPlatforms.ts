import { useQueries } from '@tanstack/react-query';
import type { Build, LibraryStory, Platform } from '@targus/core/browser';

import { getLibrary, queryKeys } from '../../api-client/index.ts';

/** One picture of a story, and the build that took it. */
export interface Capture {
  readonly story: LibraryStory;
  readonly build: Build;
}

/**
 * The accepted captures of a story on the project's other platforms. A platform that lacks the
 * story, or whose library has not loaded, adds none.
 */
export function useOtherPlatforms(
  projectId: string,
  platforms: readonly Platform[],
  storyId: string,
): Capture[] {
  const libraries = useQueries({
    queries: platforms.map((platform) => ({
      queryKey: queryKeys.library(projectId, platform),
      queryFn: () => getLibrary(projectId, platform),
    })),
  });
  return libraries.flatMap(({ data }) => {
    const build = data?.build;
    if (!build) return [];
    return data.stories
      .filter((story) => story.storyId === storyId)
      .map((story) => ({ story, build }));
  });
}
