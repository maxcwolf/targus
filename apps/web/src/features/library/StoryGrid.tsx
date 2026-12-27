import { useRouterState } from '@tanstack/react-router';
import type { LibraryBasis, LibraryStory } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { thumbnailUrl } from '../../api-client/index.ts';
import { StateBadge } from '../../components/Badges.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { plural, stateLabel } from '../../components/format.ts';
import { PathText } from '../../components/PathText.tsx';
import { useReturnTo } from '../../components/useReturnTo.ts';
import { isTall } from './capture-sizes.ts';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { entryTitle, type StoryEntry } from './stories.ts';
import { badgeOf } from './story-state.ts';
import { StoryImage } from './StoryImage.tsx';
import type { TreeNode } from './tree.ts';
import './StoryGrid.css';

export interface StoryGridProps {
  readonly basis: LibraryBasis;
  readonly place: LibraryPlace;
  /** The components with a story that matches the search, in the sidebar's order. */
  readonly components: readonly TreeNode<StoryEntry>[];
  /** The pictures are of a device's screen, which is tall where a web page is wide. */
  readonly device: boolean;
}

/** Whether the picture is of a modern phone held upright, whose corners are not seen. */
const isPhone = ({ width, height }: LibraryStory): boolean =>
  width !== null && height !== null && height > width && isTall({ width, height });

function StoryCard(props: {
  readonly basis: LibraryBasis;
  readonly place: LibraryPlace;
  readonly entry: StoryEntry;
  readonly device: boolean;
}): ReactElement {
  const { basis, place, entry, device } = props;
  const others = entry.variants.length - 1;
  const more = others > 0 ? `+${plural(others, 'variant')}` : null;
  const state = badgeOf(basis, entry);
  const said = [entryTitle(entry), more, state && stateLabel(state)].filter(Boolean).join(', ');
  return (
    <li id={entry.storyId}>
      <LibraryLink place={place} story={entry.storyId} className="story-card" aria-label={said}>
        <span className={device && isPhone(entry.main) ? 'story-thumb phone' : 'story-thumb'}>
          <StoryImage
            story={entry.main}
            alt=""
            urlOf={(hash) => thumbnailUrl(place.projectId, hash)}
          />
        </span>
        <span className="story-card-name">{entry.name}</span>
        {more === null && state === undefined ? null : (
          <span className="story-card-badges">
            {state === undefined ? null : <StateBadge state={state} />}
            {more === null ? null : <span className="pill">{more}</span>}
          </span>
        )}
      </LibraryLink>
    </li>
  );
}

/**
 * Every story as a thumbnail, under its component: the library's overview. Coming back from a story,
 * the address ends in `#<its id>`, and it opens at that card.
 */
export function StoryGrid(props: StoryGridProps): ReactElement {
  const { basis, place, components, device } = props;
  useReturnTo(useRouterState({ select: (state) => state.location.hash }));
  if (components.length === 0) return <EmptyState title="No stories match your search" />;
  return (
    <>
      {components.map(({ path, stories }) => (
        <section key={path} className="library-group" aria-label={path}>
          <h2 className="library-group-title">
            <PathText text={path} />
            <span className="lighter"> · {stories.length}</span>
          </h2>
          <ul className={device ? 'story-grid' : 'story-grid wide'}>
            {stories.map((entry) => (
              <StoryCard key={entry.storyId} {...{ basis, place, entry, device }} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
