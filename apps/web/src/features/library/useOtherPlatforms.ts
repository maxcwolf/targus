import { useQueries } from '@tanstack/react-query';
import type { Build, GetLibraryResponse, LibraryBasis, LibraryStory } from '@targus/core/browser';

import type { LibraryPlace } from './LibraryLink.tsx';
import { libraryOptions, libraryQuery } from './useLibrary.ts';

/** One picture of a story, the build it is from, and whether that captured or only accepted it. */
export interface Capture {
  readonly story: LibraryStory;
  readonly build: Build;
  readonly basis: LibraryBasis;
}

/**
 * The captures of a story on the other platforms of the same library. A platform that lacks the
 * story, or whose library has not loaded, adds none, and neither does any beside a single build: a
 * link to it shows the same for good, and the other platforms go on.
 */
export function useOtherPlatforms(
  place: LibraryPlace,
  defaultBranch: string,
  { build: shown, platforms }: GetLibraryResponse,
  storyId: string,
): Capture[] {
  const others = place.build === undefined && shown !== null ? platforms : [];
  const libraries = useQueries({
    queries: others
      .filter((platform) => platform !== shown?.platform)
      .map((platform) => {
        // Each platform has targets of its own.
        const query = libraryQuery({ ...place, platform, target: undefined }, defaultBranch);
        return libraryOptions(place.projectId, query);
      }),
  });
  return libraries.flatMap(({ data }) => {
    if (!data?.build) return [];
    const { build, basis } = data;
    return data.stories
      .filter((story) => story.storyId === storyId)
      .map((story) => ({ story, build, basis }));
  });
}
