import { useNavigate } from '@tanstack/react-router';

import type { LibraryPlace } from './LibraryLink.tsx';
import { librarySearch } from './stories.ts';

/** Whether the live story has the whole window, as Storybook on a device has it. */
export interface FullScreen {
  readonly on: boolean;
  readonly set: (on: boolean) => void;
}

/**
 * It is in the address, so that the browser's Back leaves it, as on a phone one expects, and a
 * reload or a link keeps it.
 */
export function useFullScreen(place: LibraryPlace, story: string): FullScreen {
  const navigate = useNavigate();
  return {
    on: place.full === true,
    set: (on) => {
      const { projectId } = place;
      const search = librarySearch({ ...place, story, full: on ? true : undefined });
      // Leaving takes the place of the full screen: Back must not go into it again.
      const to = { to: '/projects/$projectId/library', params: { projectId }, search } as const;
      void navigate({ ...to, replace: !on });
    },
  };
}
