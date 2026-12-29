import { useState } from 'react';

import { isPhone } from '../../components/breakpoints.ts';
import type { ViewportId } from './viewports.ts';

/** How a story is drawn, kept from story to story. */
export interface CanvasSettings {
  /** `fit` shrinks the captures to the window; `actual` is one CSS pixel per point. */
  readonly zoom: 'fit' | 'actual';
  readonly setZoom: (zoom: CanvasSettings['zoom']) => void;
  /** Draw a bezel around the screens of a device. */
  readonly framed: boolean;
  readonly toggleFramed: () => void;
  /** The screen the live story gets to see; undefined until one is picked. */
  readonly viewport: ViewportId | undefined;
  readonly setViewport: (viewport: ViewportId) => void;
  /** Show the live story's controls. A phone has no room for them until they are asked for. */
  readonly controlsOpen: boolean;
  readonly toggleControls: () => void;
  /** Loads the live story again, as it was before anybody touched it. */
  readonly reload: () => void;
  /** How often that was asked for. */
  readonly reloads: number;
}

export function useCanvasSettings(): CanvasSettings {
  const [zoom, setZoom] = useState<CanvasSettings['zoom']>('fit');
  const [framed, setFramed] = useState(true);
  const [viewport, setViewport] = useState<ViewportId>();
  const [reloads, setReloads] = useState(0);
  const [controlsOpen, setControlsOpen] = useState(() => !isPhone());
  return {
    zoom,
    setZoom,
    framed,
    toggleFramed: () => {
      setFramed(!framed);
    },
    viewport,
    setViewport,
    controlsOpen,
    toggleControls: () => {
      setControlsOpen(!controlsOpen);
    },
    reload: () => {
      setReloads(reloads + 1);
    },
    reloads,
  };
}
