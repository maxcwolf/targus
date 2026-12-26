import type { GetLibraryResponse, LibraryStory, ProjectSummary } from '@targus/core/browser';

import { isDevice } from './capture-sizes.ts';
import { Captures } from './Captures.tsx';
import { CaptureTools } from './CaptureTools.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { type StoryListing, storyKey } from './stories.ts';
import { StoryNote } from './StoryNote.tsx';
import type { StoryView } from './StoryViews.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import { useOtherPlatforms } from './useOtherPlatforms.ts';
import { VariantTabs } from './VariantTabs.tsx';

export interface CapturesViewOptions {
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  readonly entry: StoryListing;
  /** The variant picked; undefined for a story that was not captured. */
  readonly variant: LibraryStory | undefined;
  readonly settings: CanvasSettings;
}

/**
 * The story page's first view: its captures, with a tab to pick each variant. Null for a story that
 * has none.
 */
export function useCapturesView(options: CapturesViewOptions): StoryView | null {
  const { place, project, library, entry, variant, settings } = options;
  const { basis, build } = library;
  const elsewhere = useOtherPlatforms(place, project.defaultBranch, library, entry.storyId);
  if (build === null || variant === undefined) return null;
  const captures = entry.variants.map((story) => ({ story, build, basis }));
  const currentKey = storyKey(variant);
  const canFrame = [...captures, ...elsewhere].some((capture) => isDevice(capture.build));
  return {
    id: 'captures',
    label: 'Captures',
    tools: (
      <>
        <VariantTabs {...{ place, entry, variant }} />
        <CaptureTools settings={settings} canFrame={canFrame} />
      </>
    ),
    content: (
      <>
        <StoryNote {...{ basis, build }} story={variant} />
        <Captures {...{ place, captures, elsewhere, currentKey, settings }} />
      </>
    ),
  };
}
