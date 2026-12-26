import { useNavigate } from '@tanstack/react-router';
import type { LibraryStory } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Tabs } from '../../components/Tabs.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { librarySearch, type StoryListing, storyKey } from './stories.ts';
import { variantLabel } from '../../components/variant-label.ts';

/** Picks one of the variants a story was captured in; nothing when there is no choice. */
export function VariantTabs(props: {
  readonly place: LibraryPlace;
  readonly entry: StoryListing;
  readonly variant: LibraryStory;
}): ReactElement | null {
  const { place, entry, variant } = props;
  const navigate = useNavigate();
  if (entry.variants.length < 2) return null;
  return (
    <Tabs
      label="Variant"
      items={entry.variants.map((story) => ({
        id: storyKey(story),
        label: variantLabel(story.variant),
      }))}
      active={storyKey(variant)}
      onSelect={(story) => {
        const { projectId } = place;
        const search = librarySearch({ ...place, story });
        void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
      }}
    />
  );
}
