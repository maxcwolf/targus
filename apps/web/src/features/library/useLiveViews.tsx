import type { Build, LibraryStory } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { EmptyState } from '../../components/EmptyState.tsx';
import { IconButton } from '../../components/IconButton.tsx';
import { CloseIcon, FitIcon, ReloadIcon } from '../../components/icons.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView } from '../errors/index.ts';
import {
  NoStorybook,
  type PublishedStorybook,
  type StorybookEntry,
  type StorybookLookup,
} from '../storybook/index.ts';
import { isDevice, pointSize, type Size } from './capture-sizes.ts';
import { CaptureTools } from './CaptureTools.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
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
  readonly build: Build | null;
  readonly entry: StoryListing;
  /** The variant picked; undefined for a story that was not captured. */
  readonly variant: LibraryStory | undefined;
  /** Any capture of the build: they are all of the same screen. */
  readonly anyCapture: LibraryStory | undefined;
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
    <select
      className="field compact viewport-picker"
      aria-label="Viewport"
      value={current.id}
      onChange={(event) => {
        const picked = viewports.find(({ id }) => id === event.target.value);
        if (picked) settings.setViewport(picked.id);
      }}
    >
      {viewports.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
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
  if (published.status === 'error') return <ErrorView error={published.error} />;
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
  const { place, build, settings, fullScreen } = options;
  const { storybook, live, pixels } = running;
  const device = build && isDevice(build) ? pointSize(pixels, build) : null;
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
      <LiveStoryView {...{ place, storybook, entry: live, build, settings, size: viewport.size }} />
    ),
  };
}

function compareView(options: LiveViewsOptions, beside: Capture, running: RunningStory): StoryView {
  const { place, entry, settings, fullScreen } = options;
  const { storybook, live, pixels } = running;
  const { build, story: variant } = beside;
  const size = pointSize(pixels, build);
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
      <LiveStoryView {...{ place, storybook, entry: live, build, settings, size, beside }} />
    ),
  };
}

/**
 * The story page's live views: the story as it runs in the published Storybook, and that beside
 * its capture. None while the feature is off.
 */
export function useLiveViews(options: LiveViewsOptions): StoryView[] {
  const { published, build, entry, variant, anyCapture } = options;
  const entries = published.status === 'ready' ? published.entries : [];
  const live = entries.find(({ id }) => id === entry.storyId);
  const pixels = useImageSize(live && (variant ?? anyCapture)?.imageHash);
  if (published.status === 'off') return [];
  if (published.status !== 'ready' || !live) {
    return [{ id: 'interactive', label: 'Interactive', content: waiting(options) }];
  }
  const running = { storybook: published.storybook, live, pixels };
  const interactive = interactiveView(options, running);
  if (!build || !variant) return [interactive];
  return [interactive, compareView(options, { story: variant, build }, running)];
}
