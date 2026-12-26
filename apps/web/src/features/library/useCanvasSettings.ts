import { useState } from 'react';

/** How the captures are drawn, kept from story to story. */
export interface CanvasSettings {
  /** `fit` shrinks the captures to the window; `actual` is one CSS pixel per point. */
  readonly zoom: 'fit' | 'actual';
  readonly setZoom: (zoom: CanvasSettings['zoom']) => void;
  /** Draw a bezel around the screens of a device. */
  readonly framed: boolean;
  readonly toggleFramed: () => void;
}

export function useCanvasSettings(): CanvasSettings {
  const [zoom, setZoom] = useState<CanvasSettings['zoom']>('fit');
  const [framed, setFramed] = useState(true);
  return {
    zoom,
    setZoom,
    framed,
    toggleFramed: () => {
      setFramed(!framed);
    },
  };
}
