import { Link } from '@tanstack/react-router';
import type { LibraryStory } from '@targus/core/browser';
import { type CSSProperties, type ReactElement, useEffect, useRef, useState } from 'react';

import { StateBadge } from '../../components/Badges.tsx';
import { platformLabel } from '../../components/format.ts';
import { bounds, firstScreen, isDevice, isTall, pointSize, type Size } from './capture-sizes.ts';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { storyKey, storyTitle } from './stories.ts';
import { badgeOf } from './story-state.ts';
import { StoryImage } from './StoryImage.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';
import type { Capture } from './useOtherPlatforms.ts';
import { variantLabel } from '../../components/variant-label.ts';
import './Captures.css';

export interface CapturesProps {
  readonly place: LibraryPlace;
  /** Every variant of the story on the platform shown; at least one. */
  readonly captures: readonly Capture[];
  /** The same story on the project's other platforms. */
  readonly elsewhere: readonly Capture[];
  /** The `storyKey` of the variant picked. */
  readonly currentKey: string;
  readonly settings: CanvasSettings;
}

/** The variant's name, which leads to its snapshot in the build, or to the library it is from. */
function CaptureLabel({ capture, elsewhere }: Pick<CaptureFigureProps, 'capture' | 'elsewhere'>) {
  const { story, build } = capture;
  const label = variantLabel(story.variant);
  if (elsewhere) {
    // Its own target: the one in the address is of the platform on screen.
    const { platform, target } = build;
    return (
      <LibraryLink place={{ ...elsewhere, platform, target }} story={storyKey(story)}>
        {platformLabel(platform)} · {label}
      </LibraryLink>
    );
  }
  if (story.snapshotId === null) return label;
  return (
    <Link
      to="/builds/$buildId/snapshots/$snapshotId"
      params={{ buildId: build.id, snapshotId: story.snapshotId }}
      search={{ filter: 'all' }}
    >
      {label}
    </Link>
  );
}

export interface CaptureFigureProps {
  readonly capture: Capture;
  readonly points: Size;
  readonly framed: boolean;
  readonly current: boolean;
  /** Shows one screen of a story that was captured taller than that, to scroll through. */
  readonly folds?: boolean;
  readonly onSize: (hash: string, size: Size) => void;
  /** Set for a capture of another platform, whose label links there. */
  readonly elsewhere?: LibraryPlace;
}

/** The picture itself, which scrolls when it is taller than the screen that is drawn. */
function CaptureScreen(props: CaptureFigureProps & { readonly scrolls: boolean }): ReactElement {
  const { story, build } = props.capture;
  const title = storyTitle(story);
  const alt = props.elsewhere ? `${title} on ${platformLabel(build.platform)}` : title;
  // For the keyboard, which can only scroll what has focus.
  const scroller = { tabIndex: 0, role: 'group', 'aria-label': `${alt}, scrollable` };
  return (
    <div className="capture-screen" {...(props.scrolls ? scroller : {})}>
      <StoryImage main story={story} alt={alt} onSize={props.onSize} />
    </div>
  );
}

/** One capture, in its device, at the scale of the strip it is in. */
export function CaptureFigure(props: CaptureFigureProps): ReactElement {
  const { points, current } = props;
  const { story, build, basis } = props.capture;
  const { height: screenHeight } = firstScreen(points);
  const isFolded = props.folds === true && isDevice(build) && screenHeight < points.height;
  const classes = ['capture', ...(current ? ['current'] : []), ...(isFolded ? ['folded'] : [])];
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // On a phone the captures are a strip to swipe. Only the strip may move here, not the page.
    const [item, strip] = [row.current, row.current?.parentElement];
    if (!current || !item || !strip) return;
    strip.scrollLeft = item.offsetLeft - (strip.clientWidth - item.offsetWidth) / 2;
  }, [current]);
  const device = isTall(points) ? 'device tall' : 'device';
  const badge = badgeOf(basis, { variants: [story] });
  return (
    <li
      ref={row}
      className={classes.join(' ')}
      style={
        {
          '--w': String(points.width),
          '--h': String(points.height),
          '--screen-h': String(screenHeight),
        } as CSSProperties
      }
    >
      <div className={props.framed && isDevice(build) ? device : 'no-device'}>
        <CaptureScreen {...props} scrolls={isFolded} />
      </div>
      <p className="capture-label">
        <CaptureLabel {...props} />
        {isFolded ? ' · scroll for the rest' : null}
        {badge ? <StateBadge state={badge} /> : null}
      </p>
    </li>
  );
}

/** The size the API gave, so that nothing moves when the picture arrives. */
function knownSize({ width, height }: LibraryStory): Size | undefined {
  return width === null || height === null ? undefined : { width, height };
}

/**
 * Every capture of a story, side by side at one scale, so that a tablet is larger than a phone and
 * larger text looks larger. To fit means that the captures of the platform shown do; those of the
 * others follow at the same scale. One that is taller than its screen then shows a screen of it, or
 * it would push everything under it far down. A page can be longer than any window, so a web capture
 * is only fitted to the width.
 */
export function Captures(props: CapturesProps): ReactElement {
  const { place, captures, elsewhere, currentKey, settings } = props;
  const [loaded, setLoaded] = useState<ReadonlyMap<string | null, Size>>(new Map());
  const pointsOf = ({ story, build }: Capture): Size =>
    pointSize(loaded.get(story.imageHash) ?? knownSize(story), build);
  const shared = {
    framed: settings.framed,
    folds: settings.zoom === 'fit',
    onSize: (hash: string, size: Size): void => {
      setLoaded((before) => new Map([...before, [hash, size]]));
    },
  };
  const { width, height } = bounds(captures.map(pointsOf));
  const several = captures.length + elsewhere.length > 1;
  const classes = [
    'captures',
    settings.zoom,
    captures.every(({ build }) => isDevice(build)) ? 'screens' : 'pages',
    ...(several ? ['several'] : []),
  ];
  return (
    <div className="captures-pane">
      <ul
        className={classes.join(' ')}
        style={{ '--max-w': String(width), '--max-h': String(height) } as CSSProperties}
      >
        {captures.map((capture) => (
          <CaptureFigure
            key={storyKey(capture.story)}
            {...shared}
            capture={capture}
            points={pointsOf(capture)}
            current={storyKey(capture.story) === currentKey}
          />
        ))}
        {elsewhere.map((capture) => (
          <CaptureFigure
            key={`${capture.build.platform} ${storyKey(capture.story)}`}
            {...shared}
            capture={capture}
            points={pointsOf(capture)}
            current={false}
            elsewhere={place}
          />
        ))}
      </ul>
    </div>
  );
}
