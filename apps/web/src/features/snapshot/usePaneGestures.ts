import { useEffect, useEffectEvent } from 'react';

import {
  type Flip,
  flipByTouch,
  followScroll,
  panByDrag,
  type PaneTarget,
  zoomByGesture,
  zoomByPinch,
  zoomByWheel,
} from './pane-gestures.ts';
import type { Zoom } from './useZoom.ts';

/** Zoom, pan and switch the captures with a mouse, a trackpad or fingers, for as long as shown. */
export function usePaneGestures(zoom: Zoom, flip: (to: Flip) => void): void {
  const { pane } = zoom;
  const latestZoom = useEffectEvent(() => zoom);
  const onFlip = useEffectEvent(flip);
  useEffect(() => {
    if (!pane.current) return undefined;
    const stop = new AbortController();
    const target: PaneTarget = {
      pane: pane.current,
      signal: stop.signal,
      zoom: () => latestZoom(),
      flip: (to) => {
        onFlip(to);
      },
    };
    for (const listen of [
      zoomByWheel,
      zoomByGesture,
      zoomByPinch,
      panByDrag,
      flipByTouch,
      followScroll,
    ]) {
      listen(target);
    }
    return () => {
      stop.abort();
    };
  }, [pane]);
}
