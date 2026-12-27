import { useNavigate } from '@tanstack/react-router';
import type { GetLibraryResponse, LibraryStory, ProjectSummary } from '@targus/core/browser';
import { type ReactElement, useRef } from 'react';

import { StoryTitle } from '../../components/StoryTitle.tsx';
import { useInertBehind } from '../../components/useInertBehind.ts';
import type { StorybookLookup } from '../storybook/index.ts';
import type { LibraryPlace } from './LibraryLink.tsx';
import { NotCaptured } from './NotCaptured.tsx';
import { keyOnScreen, librarySearch, type StoryListing } from './stories.ts';
import { StoryDetails } from './StoryDetails.tsx';
import { StorySteps } from './StorySteps.tsx';
import { StoryViews } from './StoryViews.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import { capturesView } from './captures-view.tsx';
import { useFullScreen } from './useFullScreen.ts';
import { useLiveViews } from './useLiveViews.tsx';
import { type Capture, useOtherPlatforms } from './useOtherPlatforms.ts';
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
      <StoryTitle component={entry.title} name={entry.name} />
      <StorySteps place={place} entry={entry} entries={entries} onEscape={props.onEscape} />
    </header>
  );
}

/** Said of a story that this library has no capture of. A page of docs never has one. */
function noticeOf(props: StoryPageProps, elsewhere: readonly Capture[]): ReactElement | null {
  const { place, library, entry, variant, published } = props;
  const { build, basis } = library;
  const { storyId } = entry;
  const live = published.status === 'ready' ? published.entries : [];
  const isDocs = live.some(({ id, type }) => id === storyId && type === 'docs');
  if (build === null || variant !== undefined || isDocs) return null;
  return <NotCaptured {...{ place, build, basis, storyId, elsewhere }} />;
}

/** One story on its own: how it looks, how it behaves, and where it changed. */
export function StoryPage(props: StoryPageProps): ReactElement {
  const { place } = props;
  const { projectId } = place;
  const page = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const fullScreen = useFullScreen(place, keyOnScreen(props));
  const { project, library, entry } = props;
  const elsewhere = useOtherPlatforms(place, project.defaultBranch, library, entry.storyId);
  const captures = capturesView({ ...props, elsewhere });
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
            notice={isFull ? null : noticeOf(props, elsewhere)}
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
