import { Link } from '@tanstack/react-router';
import type { Build, GetLibraryResponse, LibraryStory, ProjectSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { ReviewPill, StateBadge } from '../../components/Badges.tsx';
import { StoryHistory } from '../history/index.ts';
import { StoryDocs } from '../story-docs/index.ts';
import { LibraryBuild } from './LibraryHeader.tsx';
import { scopeLabel } from './scope-label.ts';
import type { StoryListing } from './stories.ts';
import { variantLabel } from '../../components/variant-label.ts';

export interface StoryDetailsProps {
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  readonly entry: StoryListing;
  /** The variant picked, which the details are of; undefined for a story that was not captured. */
  readonly variant: LibraryStory | undefined;
}

/** What the build found of the story, and the way to where it is reviewed. */
function InBuild(props: {
  readonly build: Build;
  readonly variant: LibraryStory;
}): ReactElement | null {
  const { build, variant } = props;
  const { state, review, snapshotId } = variant;
  // A server that predates them says neither.
  if (state === null || snapshotId === null) return null;
  return (
    <p className="meta">
      <StateBadge state={state} />
      {review !== null && (state === 'changed' || state === 'new') ? (
        <ReviewPill review={review} />
      ) : null}
      <Link
        to="/builds/$buildId/snapshots/$snapshotId"
        params={{ buildId: build.id, snapshotId }}
        search={{ filter: 'all' }}
      >
        Open in build {build.number}
      </Link>
    </p>
  );
}

/** A story that this library has no capture of. */
function Uncaptured({ project, library, entry }: StoryDetailsProps): ReactElement {
  const { basis, build } = library;
  const where = build === null ? '' : ` on ${scopeLabel(build.platform, build.target)}`;
  const why =
    basis === 'accepted'
      ? `No accepted capture of this story${where} yet, so it has no history here.`
      : `This story was not captured${where}, so it has no history here.`;
  return (
    <div className="story-details">
      <p className="mono library-story-id">{entry.storyId}</p>
      <p className="history-variant">
        {why}{' '}
        <Link to="/projects/$projectId" params={{ projectId: project.id }}>
          Go to builds
        </Link>
      </p>
    </div>
  );
}

/** What is under the story: how its build found it, what it is made of, and where it changed. */
export function StoryDetails(props: StoryDetailsProps): ReactElement {
  const { project, library, entry, variant } = props;
  const { basis, build } = library;
  if (build === null || variant === undefined) return <Uncaptured {...props} />;
  return (
    <div className="story-details">
      <p className="subline">
        <LibraryBuild {...{ project, basis, build }} />
      </p>
      <InBuild {...{ build, variant }} />
      <p className="mono library-story-id">{entry.storyId}</p>
      <StoryDocs build={build} repo={project.repo} storyId={entry.storyId} />
      {entry.variants.length > 1 ? (
        <p className="history-variant">
          This story’s history is of <strong>{variantLabel(variant.variant)}</strong>.
        </p>
      ) : null}
      <StoryHistory
        projectId={project.id}
        story={{
          storyId: entry.storyId,
          variant: variant.variant,
          platform: build.platform,
          target: build.target,
        }}
      />
    </div>
  );
}
