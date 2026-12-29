import { useQueries } from '@tanstack/react-query';
import type {
  Build,
  GetLibraryResponse,
  LibraryBasis,
  LibraryStory,
  Platform,
} from '@targus/core/browser';

import type { LibraryPlace } from './LibraryLink.tsx';
import { libraryOptions, libraryQuery } from './useLibrary.ts';

/**
 * One picture of a story, the build it is from, and whether that captured or only accepted it, with all
 * the `stories` of its library, which tell how large the screen is (`firstScreen`).
 */
export interface Capture {
  readonly story: LibraryStory;
  readonly stories: readonly LibraryStory[];
  readonly build: Build;
  readonly basis: LibraryBasis;
}

interface Scope {
  readonly platform: Platform;
  readonly target: string | undefined;
}

/** Where else to look for a story: other targets of this platform if need be, then other platforms. */
function otherScopes({ build, stories, ...shown }: GetLibraryResponse, storyId: string): Scope[] {
  if (build === null) return [];
  const { platform } = build;
  const isCaptured = stories.some((story) => story.storyId === storyId);
  const targets = isCaptured ? [] : shown.targets.filter((target) => target !== shown.target);
  return [
    // '' is what a query without a target asks for.
    ...targets.map((target) => ({ platform, target: target || undefined })),
    // Each platform has targets of its own.
    ...shown.platforms
      .filter((other) => other !== platform)
      .map((other) => ({ platform: other, target: undefined })),
  ];
}

/**
 * The captures of a story on the other platforms of the same library, after those of the other
 * targets of the platform on screen when that has none itself. One that lacks the story, or whose
 * library has not loaded, adds none, and neither does any beside a single build: a link to it shows
 * the same for good, and the others go on.
 */
export function useOtherPlatforms(
  place: LibraryPlace,
  defaultBranch: string,
  library: GetLibraryResponse,
  storyId: string,
): Capture[] {
  const others = place.build === undefined ? otherScopes(library, storyId) : [];
  const libraries = useQueries({
    queries: others.map((scope) =>
      libraryOptions(place.projectId, libraryQuery({ ...place, ...scope }, defaultBranch)),
    ),
  });
  return libraries.flatMap(({ data }) => {
    if (!data?.build) return [];
    const { build, basis, stories } = data;
    return stories
      .filter((story) => story.storyId === storyId)
      .map((story) => ({ story, stories, build, basis }));
  });
}
