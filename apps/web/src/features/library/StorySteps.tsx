import { useNavigate } from '@tanstack/react-router';
import { type ReactElement, useMemo } from 'react';

import { useAnnounce } from '../../components/Announcer.tsx';
import { StepNav } from '../../components/StepNav.tsx';
import { useHotkeys } from '../../components/useHotkeys.ts';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { entryTitle, librarySearch, type StoryListing } from './stories.ts';

export interface StoryStepsProps {
  readonly place: LibraryPlace;
  readonly entry: StoryListing;
  /** The stories to step through, in the sidebar's order; it contains `entry`. */
  readonly entries: readonly StoryListing[];
  /** What Escape does, when it is not to go back to the overview. */
  readonly onEscape?: (() => void) | undefined;
}

/** j or → and k or ← step to the next and previous story, Escape back to the overview. */
function useStepKeys(
  place: LibraryPlace,
  current: string,
  previous: string | undefined,
  next: string | undefined,
  onEscape: (() => void) | undefined,
): void {
  const navigate = useNavigate();
  const hotkeys = useMemo(() => {
    const open =
      (story: string | undefined, hash = '') =>
      (): void => {
        const { projectId } = place;
        const search = librarySearch({ ...place, story });
        void navigate({ to: '/projects/$projectId/library', params: { projectId }, search, hash });
      };
    return {
      ...(next === undefined ? {} : { j: open(next), ArrowRight: open(next) }),
      ...(previous === undefined ? {} : { k: open(previous), ArrowLeft: open(previous) }),
      // The overview opens at this story's card.
      Escape: onEscape ?? open(undefined, current),
    };
  }, [navigate, place, current, previous, next, onEscape]);
  useHotkeys(hotkeys);
}

/** Previous and next through the library, a story at a time whatever its variants. */
export function StorySteps({ place, entry, entries, onEscape }: StoryStepsProps): ReactElement {
  const index = entries.findIndex(({ storyId }) => storyId === entry.storyId);
  const previous = entries[index - 1];
  const next = entries[index + 1];
  useStepKeys(place, entry.storyId, previous?.storyId, next?.storyId, onEscape);
  const position = `${String(index + 1)} of ${String(entries.length)}`;
  useAnnounce(entry.storyId, `${entryTitle(entry)}, ${position}`);
  return (
    <StepNav
      label="Stories"
      position={position}
      previous={previous}
      next={next}
      link={(target, props) => <LibraryLink {...props} place={place} story={target.storyId} />}
    />
  );
}
