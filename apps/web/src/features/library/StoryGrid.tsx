import type { ReactElement } from 'react';

import { imageUrl } from '../../api-client/index.ts';
import { EmptyState } from '../../components/EmptyState.tsx';
import { plural } from '../../components/format.ts';
import { PathText } from '../../components/PathText.tsx';
import { SnapshotImage } from '../../components/SnapshotImage.tsx';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { entryTitle, type StoryEntry } from './stories.ts';
import type { TreeNode } from './tree.ts';
import './StoryGrid.css';

export interface StoryGridProps {
  readonly place: LibraryPlace;
  /** The components with a story that matches the search, in the sidebar's order. */
  readonly components: readonly TreeNode<StoryEntry>[];
  /** The pictures are of web pages, which are wide where a device's screen is tall. */
  readonly wide: boolean;
}

function StoryCard(props: {
  readonly place: LibraryPlace;
  readonly entry: StoryEntry;
}): ReactElement {
  const { place, entry } = props;
  const others = entry.variants.length - 1;
  const more = others > 0 ? `+${plural(others, 'variant')}` : null;
  const title = entryTitle(entry);
  return (
    <li>
      <LibraryLink
        place={place}
        story={entry.storyId}
        className="story-card"
        aria-label={more === null ? title : `${title}, ${more}`}
      >
        <span className="story-thumb">
          <SnapshotImage src={imageUrl(entry.main.imageHash)} alt="" />
        </span>
        <span className="story-card-name">{entry.name}</span>
        {more === null ? null : <span className="pill">{more}</span>}
      </LibraryLink>
    </li>
  );
}

/** Every story as a thumbnail, under its component: the library's overview. */
export function StoryGrid({ place, components, wide }: StoryGridProps): ReactElement {
  if (components.length === 0) return <EmptyState title="No stories match your search" />;
  return (
    <>
      {components.map(({ path, stories }) => (
        <section key={path} className="library-group" aria-label={path}>
          <h2 className="library-group-title">
            <PathText text={path} />
            <span className="lighter"> · {stories.length}</span>
          </h2>
          <ul className={wide ? 'story-grid wide' : 'story-grid'}>
            {stories.map((entry) => (
              <StoryCard key={entry.storyId} place={place} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
