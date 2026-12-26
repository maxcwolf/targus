import { useNavigate } from '@tanstack/react-router';
import type { GetLibraryResponse, LibraryStory, ProjectSummary } from '@targus/core/browser';
import { type ReactElement, useRef } from 'react';

import { PathText } from '../../components/PathText.tsx';
import { useInertBehind } from '../../components/useInertBehind.ts';
import type { StorybookLookup } from '../storybook/index.ts';
import type { LibraryPlace } from './LibraryLink.tsx';
import { keyOnScreen, librarySearch, type StoryListing } from './stories.ts';
import { StoryDetails } from './StoryDetails.tsx';
import { StorySteps } from './StorySteps.tsx';
import { StoryViews } from './StoryViews.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import { useCapturesView } from './useCapturesView.tsx';
import { useFullScreen } from './useFullScreen.ts';
import { useLiveViews } from './useLiveViews.tsx';
import './StoryPage.css';

export interface StoryPageProps {
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
  /** Its `build` is null while there is none to show; the story then only runs live. */
  readonly library: GetLibraryResponse;
  readonly entry: StoryListing;
  /** The variant picked, which the history is of; undefined for a story that was not captured. */
  readonly variant: LibraryStory | undefined;
  /** The published Storybook, and the branch it was looked for on. */
  readonly published: StorybookLookup;
  readonly branch: string;
  /** The stories previous and next step through; it contains `entry`. */
  readonly entries: readonly StoryListing[];
  readonly settings: CanvasSettings;
  /** Opens the list of stories, on a small screen. */
  readonly storiesButton: ReactElement;
}

interface StoryBarProps extends StoryPageProps {
  /** What Escape does, when it is not to go back to the overview. */
  readonly onEscape: (() => void) | undefined;
}

function StoryBar(props: StoryBarProps): ReactElement {
  const { place, entry, entries } = props;
  return (
    <header className="story-bar">
      {props.storiesButton}
      <h1 className="snapshot-title">
        <span className="story-component">
          <PathText text={entry.title} />
        </span>
        {' : '}
        <span className="story-name">{entry.name}</span>
      </h1>
      <StorySteps place={place} entry={entry} entries={entries} onEscape={props.onEscape} />
    </header>
  );
}

/** One story on its own: how it looks, how it behaves, and where it changed. */
export function StoryPage(props: StoryPageProps): ReactElement {
  const { place } = props;
  const { projectId } = place;
  const page = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const fullScreen = useFullScreen(place, keyOnScreen(props));
  const captures = useCapturesView(props);
  const live = useLiveViews({ ...props, fullScreen });
  const views = captures ? [captures, ...live] : live;
  const view = views.find(({ id }) => id === place.view) ?? views[0];
  const isFull = view?.fullScreen === true;
  useInertBehind(page, isFull);
  const leaveFullScreen = (): void => {
    fullScreen.set(false);
  };
  return (
    <div ref={page} className={isFull ? 'story-page full-screen' : 'story-page'}>
      <div className="story-stage">
        <StoryBar {...props} onEscape={isFull ? leaveFullScreen : undefined} />
        {view ? (
          <StoryViews
            views={views}
            view={view}
            onSelect={(id) => {
              const search = librarySearch({ ...place, story: keyOnScreen(props), view: id });
              void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
            }}
          />
        ) : null}
      </div>
      <StoryDetails {...props} />
    </div>
  );
}
