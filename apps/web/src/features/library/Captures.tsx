import type { Platform } from '@targus/core/browser';
import { type CSSProperties, type ReactElement, useEffect, useRef, useState } from 'react';

import { imageUrl } from '../../api-client/index.ts';
import { platformLabel } from '../../components/format.ts';
import { SnapshotImage } from '../../components/SnapshotImage.tsx';
import { bounds, isDevice, isTall, pointSize, type Size } from './capture-sizes.ts';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { storyKey, storyTitle } from './stories.ts';
import type { CanvasSettings } from './useCanvasSettings.ts';
import type { Capture } from './useOtherPlatforms.ts';
import { variantLabel } from './variant-label.ts';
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

/** One capture, in its device, at the scale of the strip it is in. */
export function CaptureFigure(props: {
  readonly capture: Capture;
  readonly points: Size;
  readonly framed: boolean;
  readonly current: boolean;
  readonly onSize: (hash: string, size: Size) => void;
  /** Set for a capture of another platform, whose label links there. */
  readonly elsewhere?: LibraryPlace;
}): ReactElement {
  const { points, current, elsewhere } = props;
  const { story, build } = props.capture;
  const { imageHash } = story;
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // On a phone the captures are a strip to swipe. Only the strip may move here, not the page.
    const [item, strip] = [row.current, row.current?.parentElement];
    if (!current || !item || !strip) return;
    strip.scrollLeft = item.offsetLeft - (strip.clientWidth - item.offsetWidth) / 2;
  }, [current]);
  const device = isTall(points) ? 'device tall' : 'device';
  const where: Platform = build.platform;
  const label = variantLabel(story.variant);
  return (
    <li
      ref={row}
      className={current ? 'capture current' : 'capture'}
      style={{ '--w': String(points.width), '--h': String(points.height) } as CSSProperties}
    >
      <div className={props.framed && isDevice(build) ? device : 'no-device'}>
        <div className="capture-screen">
          <SnapshotImage
            src={imageUrl(imageHash)}
            alt={elsewhere ? `${storyTitle(story)} on ${platformLabel(where)}` : storyTitle(story)}
            onLoad={(_, pixels) => {
              props.onSize(imageHash, pixels);
            }}
          />
        </div>
      </div>
      <p className="capture-label">
        {elsewhere ? (
          <LibraryLink place={{ ...elsewhere, platform: where }} story={storyKey(story)}>
            {platformLabel(where)} · {label}
          </LibraryLink>
        ) : (
          label
        )}
      </p>
    </li>
  );
}

/**
 * Every capture of a story, side by side at one scale, so that a tablet is larger than a phone and
 * larger text looks larger. To fit means that the captures of the platform shown do; those of the
 * others follow at the same scale. A page can be longer than any window, so a web capture is only
 * fitted to the width.
 */
export function Captures(props: CapturesProps): ReactElement {
  const { place, captures, elsewhere, currentKey, settings } = props;
  const [loaded, setLoaded] = useState<ReadonlyMap<string, Size>>(new Map());
  const pointsOf = ({ story, build }: Capture): Size =>
    pointSize(loaded.get(story.imageHash), build);
  const shared = {
    framed: settings.framed,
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
