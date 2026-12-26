import { useNavigate } from '@tanstack/react-router';
import { type ReactElement, useMemo } from 'react';

import { ChevronLeftIcon, ChevronRightIcon } from '../../components/icons.tsx';
import { StepNav } from '../../components/StepNav.tsx';
import { Tooltip } from '../../components/Tooltip.tsx';
import { useHotkeys } from '../snapshot/index.ts';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { librarySearch, type StoryListing } from './stories.ts';

export interface StoryStepsProps {
  readonly place: LibraryPlace;
  readonly entry: StoryListing;
  /** The stories to step through, in the sidebar's order; it contains `entry`. */
  readonly entries: readonly StoryListing[];
  /** What Escape does, when it is not to go back to the overview. */
  readonly onEscape?: (() => void) | undefined;
}

function StepLink(props: {
  readonly place: LibraryPlace;
  readonly target: StoryListing | undefined;
  readonly label: 'Previous' | 'Next';
  readonly title: string;
}): ReactElement {
  const icon = props.label === 'Previous' ? <ChevronLeftIcon /> : <ChevronRightIcon />;
  const { place, target, title } = props;
  return (
    <Tooltip text={title}>
      {(describedBy) =>
        target ? (
          <LibraryLink
            className="icon-button"
            place={place}
            story={target.storyId}
            aria-label={props.label}
            aria-describedby={describedBy}
          >
            {icon}
          </LibraryLink>
        ) : (
          <span className="icon-button disabled" aria-disabled="true">
            {icon}
          </span>
        )
      }
    </Tooltip>
  );
}

/** j or → and k or ← step to the next and previous story, Escape back to the overview. */
function useStepKeys(
  place: LibraryPlace,
  previous: string | undefined,
  next: string | undefined,
  onEscape: (() => void) | undefined,
): void {
  const navigate = useNavigate();
  const hotkeys = useMemo(() => {
    const open = (story: string | undefined) => (): void => {
      const { projectId } = place;
      const search = librarySearch({ ...place, story });
      void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
    };
    return {
      ...(next === undefined ? {} : { j: open(next), ArrowRight: open(next) }),
      ...(previous === undefined ? {} : { k: open(previous), ArrowLeft: open(previous) }),
      Escape: onEscape ?? open(undefined),
    };
  }, [navigate, place, previous, next, onEscape]);
  useHotkeys(hotkeys);
}

/** Previous and next through the library, a story at a time whatever its variants. */
export function StorySteps({ place, entry, entries, onEscape }: StoryStepsProps): ReactElement {
  const index = entries.findIndex(({ storyId }) => storyId === entry.storyId);
  const previous = entries[index - 1];
  const next = entries[index + 1];
  useStepKeys(place, previous?.storyId, next?.storyId, onEscape);
  return (
    <StepNav
      label="Stories"
      position={`${String(index + 1)} of ${String(entries.length)}`}
      previous={
        <StepLink place={place} target={previous} label="Previous" title="Previous (k or ←)" />
      }
      next={<StepLink place={place} target={next} label="Next" title="Next (j or →)" />}
    />
  );
}
