import type { GetLibraryResponse, LibraryStory } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { EmptyState } from '../../components/EmptyState.tsx';
import { IconButton } from '../../components/IconButton.tsx';
import { CloseIcon, FitIcon, ReloadIcon } from '../../components/icons.tsx';
import { Select } from '../../components/Select.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView } from '../errors/index.ts';
import {
  NoStorybook,
  type PublishedStorybook,
  type StorybookEntry,
  type StorybookLookup,
} from '../storybook/index.ts';
import { firstScreen, isDevice, pointSize, type Size } from './capture-sizes.ts';
import { CaptureTools } from './CaptureTools.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { goesDark } from './live-label.ts';
import { LiveStoryView } from './LiveStoryView.tsx';
import type { StoryListing } from './stories.ts';
import type { StoryView } from './StoryViews.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import type { FullScreen } from './useFullScreen.ts';
import { useImageSize } from './useImageSize.ts';
import type { Capture } from './useOtherPlatforms.ts';
import { VariantTabs } from './VariantTabs.tsx';
import { currentViewport, type Viewport, viewportsFor } from './viewports.ts';

export interface LiveViewsOptions {
  readonly place: LibraryPlace;
  readonly published: StorybookLookup;
  /** The branch asked for, to say that it has no Storybook. */
  readonly branch: string;
  readonly library: GetLibraryResponse;
  readonly entry: StoryListing;
  /** The variant picked; undefined for a story that was not captured. */
  readonly variant: LibraryStory | undefined;
  readonly settings: CanvasSettings;
  readonly fullScreen: FullScreen;
}

function ViewportPicker(props: {
  readonly viewports: readonly Viewport[];
  readonly current: Viewport;
  readonly settings: CanvasSettings;
}): ReactElement {
  const { viewports, current, settings } = props;
  return (
    <Select
      className="viewport-picker"
      label="Viewport"
      options={viewports}
      value={current.id}
      onSelect={settings.setViewport}
    />
  );
}

/** The live story's own buttons, which stay in reach when it has the whole window. */
function LiveTools(props: {
  readonly entry: StorybookEntry;
  readonly settings: CanvasSettings;
  readonly fullScreen: FullScreen;
}): ReactElement {
  const { entry, settings, fullScreen } = props;
  const { controlsOpen } = settings;
  return (
    <span className="live-tools">
      {entry.type === 'docs' ? null : (
        <button
          type="button"
          className="icon-button"
          aria-expanded={controlsOpen}
          aria-pressed={controlsOpen}
          onClick={settings.toggleControls}
        >
          Controls
        </button>
      )}
      <IconButton label="Reload story" onClick={settings.reload}>
        <ReloadIcon />
      </IconButton>
      <IconButton
        label={fullScreen.on ? 'Leave full screen' : 'Full screen'}
        onClick={() => {
          fullScreen.set(!fullScreen.on);
        }}
      >
        {fullScreen.on ? <CloseIcon /> : <FitIcon />}
      </IconButton>
    </span>
  );
}

/** The live view while there is no story to show in it: why, and what to do. */
function waiting({ published, branch }: LiveViewsOptions): ReactElement {
  if (published.status === 'loading')
    return <Skeleton label="Loading Storybook…" variant="viewer" />;
  if (published.status === 'error')
    return <ErrorView error={published.error} what="the published Storybook" />;
  if (published.status !== 'ready') return <NoStorybook branch={branch} />;
  return (
    <EmptyState title="This story is not in the published Storybook">
      <p>The web Storybook of this commit was built without it.</p>
    </EmptyState>
  );
}

interface RunningStory {
  readonly storybook: PublishedStorybook;
  readonly live: StorybookEntry;
  /** The size in pixels of the story's capture, else of another one of the build, once known. */
  readonly pixels: Size | undefined;
}

function interactiveView(options: LiveViewsOptions, running: RunningStory): StoryView {
  const { place, variant, settings, fullScreen } = options;
  const { build, basis, stories } = options.library;
  const captured = build && variant ? { story: variant, stories, build, basis } : undefined;
  const { storybook, live, pixels } = running;
  // Of a capture taller than its screen the live story gets a screen, and scrolls as on the device.
  const device =
    build && isDevice(build) ? firstScreen(pointSize(pixels, build), { build, stories }) : null;
  const viewports = viewportsFor(device);
  const viewport = currentViewport(viewports, settings.viewport, build);
  return {
    id: 'interactive',
    label: 'Interactive',
    fullScreen: fullScreen.on,
    tools: (
      <>
        <ViewportPicker {...{ viewports, current: viewport, settings }} />
        {viewport.size ? <CaptureTools settings={settings} canFrame /> : null}
        <LiveTools entry={live} {...{ settings, fullScreen }} />
      </>
    ),
    content: (
      <LiveStoryView
        {...{ place, storybook, entry: live, build, settings, size: viewport.size, captured }}
        dark={goesDark(options.library)}
      />
    ),
  };
}

function compareView(options: LiveViewsOptions, beside: Capture, running: RunningStory): StoryView {
  const { place, entry, settings, fullScreen } = options;
  const { storybook, live, pixels } = running;
  const { build, story: variant } = beside;
  const points = pointSize(pixels, build);
  const size = isDevice(build) ? firstScreen(points, beside) : points;
  return {
    id: 'compare',
    label: 'Compare',
    fullScreen: fullScreen.on,
    tools: (
      <>
        <VariantTabs {...{ place, entry, variant }} />
        <CaptureTools settings={settings} canFrame={isDevice(build)} />
        <LiveTools entry={live} {...{ settings, fullScreen }} />
      </>
    ),
    content: (
      <LiveStoryView
        {...{ place, storybook, entry: live, build, settings, size, beside, points }}
        dark={goesDark(options.library)}
      />
    ),
  };
}

/**
 * The story page's live views: the story as it runs in the published Storybook, and that beside
 * its capture. None while the feature is off.
 */
export function useLiveViews(options: LiveViewsOptions): StoryView[] {
  const { published, library, entry, variant } = options;
  const { basis, build, stories } = library;
  const entries = published.status === 'ready' ? published.entries : [];
  const live = entries.find(({ id }) => id === entry.storyId);
  // Without a capture of its own any other will do: they are all of the same screen.
  const pixels = useImageSize(live && (variant ?? stories[0])?.imageHash);
  if (published.status === 'off') return [];
  if (published.status !== 'ready' || !live) {
    return [{ id: 'interactive', label: 'Interactive', content: waiting(options) }];
  }
  const running = { storybook: published.storybook, live, pixels };
  const interactive = interactiveView(options, running);
  if (!build || !variant) return [interactive];
  return [interactive, compareView(options, { story: variant, stories, build, basis }, running)];
}
