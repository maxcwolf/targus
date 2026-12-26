import { Link, useNavigate } from '@tanstack/react-router';
import type { Build, LibraryStory, Platform, ProjectSummary } from '@targus/core/browser';
import { type ReactElement, useRef } from 'react';

import { PathText } from '../../components/PathText.tsx';
import { useInertBehind } from '../../components/useInertBehind.ts';
import { StoryHistory } from '../history/index.ts';
import type { StorybookLookup } from '../storybook/index.ts';
import { LibraryBuild, PlatformSwitch } from './LibraryHeader.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { librarySearch, type StoryListing, storyKey } from './stories.ts';
import { StorySteps } from './StorySteps.tsx';
import { StoryViews } from './StoryViews.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import { useCapturesView } from './useCapturesView.tsx';
import { useFullScreen } from './useFullScreen.ts';
import { useLiveViews } from './useLiveViews.tsx';
import { variantLabel } from '../../components/variant-label.ts';
import './StoryPage.css';

export interface StoryPageProps {
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
  /** Null while the project has no accepted build. */
  readonly build: Build | null;
  readonly platforms: readonly Platform[];
  readonly entry: StoryListing;
  /** The variant picked, which the history is of; undefined for a story that was not captured. */
  readonly variant: LibraryStory | undefined;
  /** Any capture of the build. */
  readonly anyCapture: LibraryStory | undefined;
  /** The published Storybook, and the branch it was looked for on. */
  readonly published: StorybookLookup;
  readonly branch: string;
  /** The stories previous and next step through; it contains `entry`. */
  readonly entries: readonly StoryListing[];
  readonly settings: CanvasSettings;
  /** Opens the list of stories, on a small screen. */
  readonly storiesButton: ReactElement;
}

const keyOf = ({ entry, variant }: Pick<StoryPageProps, 'entry' | 'variant'>): string =>
  variant ? storyKey(variant) : entry.storyId;

interface StoryBarProps extends StoryPageProps {
  /** What Escape does, when it is not to go back to the overview. */
  readonly onEscape: (() => void) | undefined;
}

function StoryBar(props: StoryBarProps): ReactElement {
  const { place, build, platforms, entry, entries } = props;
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
      <PlatformSwitch
        place={place}
        platforms={platforms}
        current={place.platform ?? build?.platform ?? null}
        story={keyOf(props)}
      />
      <StorySteps place={place} entry={entry} entries={entries} onEscape={props.onEscape} />
    </header>
  );
}

function StoryDetails(props: StoryPageProps): ReactElement {
  const { place, project, build, entry, variant } = props;
  if (build === null || variant === undefined) {
    return (
      <div className="story-details">
        <p className="mono library-story-id">{entry.storyId}</p>
        <p className="history-variant">
          No accepted capture of this story yet, so it has no history.{' '}
          <Link to="/projects/$projectId" params={{ projectId: project.id }}>
            Go to builds
          </Link>
        </p>
      </div>
    );
  }
  return (
    <div className="story-details">
      <p className="subline">
        <LibraryBuild project={project} build={build} />
      </p>
      <p className="mono library-story-id">{entry.storyId}</p>
      {entry.variants.length > 1 ? (
        <p className="history-variant">
          This story’s history is of <strong>{variantLabel(variant.variant)}</strong>.
        </p>
      ) : null}
      <StoryHistory
        projectId={place.projectId}
        story={{ storyId: entry.storyId, variant: variant.variant, platform: build.platform }}
      />
    </div>
  );
}

/** One story on its own: how it looks, how it behaves, and where it changed. */
export function StoryPage(props: StoryPageProps): ReactElement {
  const { place } = props;
  const { projectId } = place;
  const page = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const fullScreen = useFullScreen(place, keyOf(props));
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
              const search = librarySearch({ ...place, story: keyOf(props), view: id });
              void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
            }}
          />
        ) : null}
      </div>
      <StoryDetails {...props} />
    </div>
  );
}
