import { Link, useNavigate } from '@tanstack/react-router';
import type { LibraryStory, Platform } from '@targus/core/browser';
import { type ReactElement, useMemo } from 'react';

import { imageUrl } from '../../api-client/index.ts';
import { ChevronLeftIcon, ChevronRightIcon } from '../../components/icons.tsx';
import { PathText } from '../../components/PathText.tsx';
import { SnapshotImage } from '../../components/SnapshotImage.tsx';
import { StepNav } from '../../components/StepNav.tsx';
import { Tooltip } from '../../components/Tooltip.tsx';
import { StoryHistory } from '../history/index.ts';
import { useHotkeys } from '../snapshot/index.ts';
import { librarySearch, storyKey, storyTitle } from './stories.ts';

export interface StoryCanvasProps {
  readonly projectId: string;
  /** The `?platform=` the library was opened with, kept by every link. */
  readonly platform: Platform | undefined;
  /** The platform of the library on screen, which the story's history is read for. */
  readonly shownPlatform: Platform;
  readonly story: LibraryStory;
  /** The stories previous/next step through; it contains `story`. */
  readonly stories: readonly LibraryStory[];
}

function StepLink(props: {
  readonly projectId: string;
  readonly platform: Platform | undefined;
  readonly target: LibraryStory | undefined;
  readonly label: 'Previous' | 'Next';
  readonly title: string;
}): ReactElement {
  const icon = props.label === 'Previous' ? <ChevronLeftIcon /> : <ChevronRightIcon />;
  const { target, title } = props;
  return (
    <Tooltip text={title}>
      {(describedBy) =>
        target ? (
          <Link
            className="icon-button"
            to="/projects/$projectId/library"
            params={{ projectId: props.projectId }}
            search={librarySearch(props.platform, storyKey(target))}
            aria-label={props.label}
            aria-describedby={describedBy}
          >
            {icon}
          </Link>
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
  projectId: string,
  platform: Platform | undefined,
  previous: LibraryStory | undefined,
  next: LibraryStory | undefined,
): void {
  const navigate = useNavigate();
  const hotkeys = useMemo(() => {
    const open = (target: LibraryStory | undefined) => (): void => {
      const search = librarySearch(platform, target ? storyKey(target) : undefined);
      void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
    };
    return {
      ...(next ? { j: open(next), ArrowRight: open(next) } : {}),
      ...(previous ? { k: open(previous), ArrowLeft: open(previous) } : {}),
      Escape: open(undefined),
    };
  }, [navigate, projectId, platform, previous, next]);
  useHotkeys(hotkeys);
}

/** One story on its own, like Storybook's canvas, with previous/next through the library. */
export function StoryCanvas(props: StoryCanvasProps): ReactElement {
  const { projectId, platform, shownPlatform, story, stories } = props;
  const index = stories.findIndex((candidate) => storyKey(candidate) === storyKey(story));
  const previous = stories[index - 1];
  const next = stories[index + 1];
  useStepKeys(projectId, platform, previous, next);
  const label = storyTitle(story);
  return (
    <div className="story-canvas">
      <div className="story-canvas-bar">
        <div className="bar-title-text">
          <h2 className="snapshot-title" title={label}>
            <PathText text={label} />
          </h2>
          <p className="subline mono">{story.storyId}</p>
        </div>
        <StepNav
          label="Stories"
          position={`${String(index + 1)} of ${String(stories.length)}`}
          previous={
            <StepLink
              projectId={projectId}
              platform={platform}
              target={previous}
              label="Previous"
              title="Previous (k or ←)"
            />
          }
          next={
            <StepLink
              projectId={projectId}
              platform={platform}
              target={next}
              label="Next"
              title="Next (j or →)"
            />
          }
        />
      </div>
      <div className="story-stage">
        <SnapshotImage src={imageUrl(story.imageHash)} alt={label} />
      </div>
      <StoryHistory
        projectId={projectId}
        story={{ storyId: story.storyId, variant: story.variant, platform: shownPlatform }}
      />
    </div>
  );
}
