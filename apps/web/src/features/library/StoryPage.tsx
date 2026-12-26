import { useNavigate } from '@tanstack/react-router';
import type { Build, LibraryStory, Platform, ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { PathText } from '../../components/PathText.tsx';
import { StoryHistory } from '../history/index.ts';
import { LibraryBuild, PlatformSwitch } from './LibraryHeader.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { librarySearch, type StoryEntry, storyKey } from './stories.ts';
import { StorySteps } from './StorySteps.tsx';
import { StoryViews } from './StoryViews.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import { useCapturesView } from './useCapturesView.tsx';
import { variantLabel } from './variant-label.ts';
import './StoryPage.css';

export interface StoryPageProps {
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
  readonly build: Build;
  readonly platforms: readonly Platform[];
  readonly entry: StoryEntry;
  /** The variant picked, which the history is of. */
  readonly variant: LibraryStory;
  /** The stories previous and next step through; it contains `entry`. */
  readonly entries: readonly StoryEntry[];
  readonly settings: CanvasSettings;
  /** Opens the list of stories, on a small screen. */
  readonly storiesButton: ReactElement;
}

function StoryBar(props: StoryPageProps): ReactElement {
  const { place, build, platforms, entry, entries, variant } = props;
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
        current={place.platform ?? build.platform}
        story={storyKey(variant)}
      />
      <StorySteps place={place} entry={entry} entries={entries} />
    </header>
  );
}

function StoryDetails(props: StoryPageProps): ReactElement {
  const { place, project, build, entry, variant } = props;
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

/**
 * One story on its own: how it looks, and where it changed. Its other views (the live one, and the
 * two side by side) are more entries of `views`.
 */
export function StoryPage(props: StoryPageProps): ReactElement {
  const { place, variant } = props;
  const { projectId, platform } = place;
  const navigate = useNavigate();
  const captures = useCapturesView(props);
  return (
    <>
      <StoryBar {...props} />
      <StoryViews
        views={[captures]}
        active={place.view}
        onSelect={(view) => {
          const search = librarySearch({ story: storyKey(variant), platform, view });
          void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
        }}
      />
      <StoryDetails {...props} />
    </>
  );
}
