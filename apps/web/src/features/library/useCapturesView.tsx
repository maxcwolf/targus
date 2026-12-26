import { useNavigate } from '@tanstack/react-router';
import type { Build, LibraryStory, Platform } from '@targus/core/browser';

import { Tabs } from '../../components/Tabs.tsx';
import { isDevice } from './capture-sizes.ts';
import { Captures } from './Captures.tsx';
import { CaptureTools } from './CaptureTools.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { librarySearch, type StoryEntry, storyKey } from './stories.ts';
import type { StoryView } from './StoryViews.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import { useOtherPlatforms } from './useOtherPlatforms.ts';
import { variantLabel } from './variant-label.ts';

export interface CapturesViewOptions {
  readonly place: LibraryPlace;
  readonly build: Build;
  readonly platforms: readonly Platform[];
  readonly entry: StoryEntry;
  /** The variant picked. */
  readonly variant: LibraryStory;
  readonly settings: CanvasSettings;
}

/** The story page's first view: the accepted captures, with a tab to pick each variant. */
export function useCapturesView(options: CapturesViewOptions): StoryView {
  const { place, build, platforms, entry, variant, settings } = options;
  const { projectId, platform, view } = place;
  const navigate = useNavigate();
  const others = platforms.filter((other) => other !== build.platform);
  const elsewhere = useOtherPlatforms(projectId, others, entry.storyId);
  const captures = entry.variants.map((story) => ({ story, build }));
  const currentKey = storyKey(variant);
  const variants = entry.variants.map((story) => ({
    id: storyKey(story),
    label: variantLabel(story.variant),
  }));
  const pick = (story: string): void => {
    const search = librarySearch({ story, platform, view });
    void navigate({ to: '/projects/$projectId/library', params: { projectId }, search });
  };
  const canFrame = [...captures, ...elsewhere].some((capture) => isDevice(capture.build));
  return {
    id: 'captures',
    label: 'Captures',
    tools: (
      <>
        {variants.length > 1 ? (
          <Tabs label="Variant" items={variants} active={currentKey} onSelect={pick} />
        ) : null}
        <CaptureTools settings={settings} canFrame={canFrame} />
      </>
    ),
    content: <Captures {...{ place, captures, elsewhere, currentKey, settings }} />,
  };
}
