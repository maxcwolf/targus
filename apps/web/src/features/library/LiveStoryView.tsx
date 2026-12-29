import { Link } from '@tanstack/react-router';
import type { Build } from '@targus/core/browser';
import type { CSSProperties, ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { shortSha } from '../../components/format.ts';
import {
  Controls,
  type LiveStory,
  type PublishedStorybook,
  type ScreenSize,
  type StorybookEntry,
  StorybookFrame,
  useLiveStory,
} from '../storybook/index.ts';
import { isDevice, isTall, type SafeArea, safeArea, type Size } from './capture-sizes.ts';
import { CaptureFigure } from './Captures.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { liveLabel, plainLabel } from './live-label.ts';
import { entryTitle, librarySearch } from './stories.ts';
import type { CanvasSettings } from './useCanvasSettings.ts';
import type { Capture } from './useOtherPlatforms.ts';
import './LiveStoryView.css';

export interface LiveStoryViewProps {
  readonly place: LibraryPlace;
  readonly storybook: PublishedStorybook;
  readonly entry: StorybookEntry;
  /** The build of the captures; null when there is none. */
  readonly build: Build | null;
  readonly settings: CanvasSettings;
  /** The screen the story gets to see; null takes all the room there is. */
  readonly size: ScreenSize | null;
  /** The app is known to have a dark look, which it then has on a dark system. */
  readonly dark: boolean;
  /** The capture of the same story, if there is one, which is not on screen; */
  readonly captured?: Capture | undefined;
  /** or the one to compare it with, */
  readonly beside?: Capture;
  /** and the size of that, which can be taller than the screen. */
  readonly points?: Size;
}

type Running = LiveStoryViewProps & { readonly live: LiveStory };

/** What this is, and what it is not: neither the device nor, perhaps, the commit of the captures. */
function LiveNote({ place, live, entry, build, captured }: Running): ReactElement {
  const { projectId } = place;
  const { branch, sha } = live.storybook;
  const label = captured ? liveLabel(captured) : plainLabel;
  // Its branch may be another one than that of the captures, to which the way back leads.
  const search = librarySearch({ ...place, story: entry.id, sha, full: undefined });
  return (
    <p className="live-note">
      {build === null || isDevice(build) ? (
        <span>Web preview (react-native-web), not the device</span>
      ) : null}
      {label === plainLabel ? null : <span>{label}, so it can differ from the capture</span>}
      <span>
        Storybook of <span className="mono">{branch}</span> at{' '}
        <span className="mono">{shortSha(sha)}</span>
        {build !== null && build.sha !== sha ? (
          <>
            , the captures are of <span className="mono">{shortSha(build.sha)}</span>
          </>
        ) : null}
      </span>
      <Link to="/projects/$projectId/storybook" params={{ projectId }} search={search}>
        Open full Storybook
      </Link>
    </p>
  );
}

/** `--w` and `--h` of a screen, which Captures.css draws it by; none for one that fills. */
function screenStyle(size: ScreenSize | null, prefix = ''): CSSProperties | undefined {
  if (size === null) return undefined;
  const [width, height] = [String(size.width), String(size.height)];
  return { [`--${prefix}w`]: width, [`--${prefix}h`]: height };
}

/** The class of what is around the live screen: the bezel of a phone or a tablet, or nothing. */
function bezelClass({ size, beside, settings }: LiveStoryViewProps): string {
  // The capture of a page has no device around it, so neither has what is compared with it.
  const isPage = beside !== undefined && !isDevice(beside.build);
  if (size === null || isPage || !settings.framed) return 'no-device';
  return isTall(size) ? 'device tall' : 'device';
}

const noArea: SafeArea = { top: 0, bottom: 0 };

/** The live screen: the story between the bars that a phone draws, as in a capture of one. */
function LiveScreen({ live, entry, size, build, dark }: Running): ReactElement {
  const android = build?.platform === 'android';
  const { top, bottom } = (size === null || android ? null : safeArea(size)) ?? noArea;
  const style = { '--safe-top': String(top), '--safe-bottom': String(bottom) } as CSSProperties;
  return (
    <div className={`capture-screen live-screen${dark ? ' goes-dark' : ''}`} style={style}>
      <StorybookFrame
        live={live}
        size={size && { width: size.width, height: size.height - top - bottom }}
        title={`${entryTitle(entry)}, live`}
      />
    </div>
  );
}

/** The strip of Captures.tsx, with the live story as the last, or the only, picture in it. */
function LiveStrip(props: Running): ReactElement {
  const { settings, size, beside, points = size } = props;
  const classes = ['captures', settings.zoom, size ? 'screens' : 'fill', beside ? 'several' : ''];
  return (
    <div className="captures-pane">
      <ul className={classes.join(' ').trim()} style={screenStyle(size, 'max-')}>
        {beside && points ? (
          <CaptureFigure
            key="capture"
            capture={beside}
            points={points}
            folds={settings.zoom === 'fit'}
            framed={settings.framed}
            current={false}
            onSize={() => undefined}
          />
        ) : null}
        <li key="live" className="capture" style={screenStyle(size)}>
          <div className={bezelClass(props)}>
            <LiveScreen {...props} />
          </div>
          <p className="capture-label">{beside ? liveLabel(beside) : plainLabel}</p>
        </li>
      </ul>
    </div>
  );
}

/** Why there is no story in the preview, and the way to get it back. */
function Trouble({ live, settings }: Running): ReactElement | null {
  const { phase } = live;
  if (phase !== 'silent' && phase !== 'gone') return null;
  return (
    <Banner role="alert" tone="error" action={<Button onClick={settings.reload}>Try again</Button>}>
      {phase === 'gone'
        ? 'The story opened another page in its place.'
        : 'The Storybook does not answer. It may still be loading.'}
    </Banner>
  );
}

/**
 * A story that runs, in the same strip and at the same scale as the captures. With `beside` its
 * capture is there too. Both are one component, and so is every size, so that the preview keeps
 * running, with what was typed into it, when the reader goes from one to the other.
 */
export function LiveStoryView(props: LiveStoryViewProps): ReactElement {
  const { storybook, entry, settings } = props;
  const live = useLiveStory(storybook, entry, settings.reloads);
  const running = { ...props, live };
  return (
    <div className="live">
      <div className="live-canvas">
        <Trouble {...running} />
        <LiveStrip {...running} />
        <LiveNote {...running} />
      </div>
      {settings.controlsOpen && entry.type !== 'docs' ? (
        <Controls key={entry.id} live={live} />
      ) : null}
    </div>
  );
}
