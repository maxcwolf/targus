import { type ReactElement, type RefObject, useLayoutEffect, useRef, useState } from 'react';

import { previewSandbox } from './preview-sandbox.ts';
import type { LiveStory } from './useLiveStory.ts';
import './storybook.css';

/** The size of a screen, in points. */
export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

export interface StorybookFrameProps {
  readonly live: LiveStory;
  /** Names the iframe for a screen reader: the story in it. */
  readonly title: string;
  /**
   * The screen the story gets to see, scaled to the width there is. Null is as large as the
   * place the frame is in.
   */
  readonly size: ScreenSize | null;
}

/** The width of the box, kept up to date. */
function useWidth(): readonly [RefObject<HTMLDivElement | null>, number] {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => {
      setWidth(element.clientWidth);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [box, width];
}

/** The preview of a published Storybook, in its sandbox. */
export function StorybookFrame({ live, title, size }: StorybookFrameProps): ReactElement {
  const [box, width] = useWidth();
  const { frame, preview, phase } = live;
  return (
    <div ref={box} className="storybook-frame" aria-busy={phase === 'starting'}>
      <iframe
        // A new element for a new page: a changed `src` would be a step in the browser's history.
        key={preview.key}
        ref={frame}
        src={preview.src}
        title={title}
        onLoad={live.onLoad}
        {...previewSandbox}
        style={
          size === null
            ? undefined
            : {
                width: size.width,
                height: size.height,
                transform: `scale(${String(width / size.width)})`,
              }
        }
      />
      {phase === 'starting' ? (
        <div className="storybook-frame-cover skeleton-bar" role="status">
          <span className="sr-only">Starting the Storybook…</span>
        </div>
      ) : null}
    </div>
  );
}
