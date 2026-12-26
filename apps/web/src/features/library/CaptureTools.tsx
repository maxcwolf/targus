import type { ReactElement } from 'react';

import { IconButton } from '../../components/IconButton.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';

const zooms = [
  { id: 'fit', label: 'Fit', tooltip: 'As large as the window allows' },
  { id: 'actual', label: '100%', tooltip: 'The size on the device' },
] as const;

/** The captures' zoom, and whether a device is drawn around them. */
export function CaptureTools(props: {
  readonly settings: CanvasSettings;
  /** False when nothing on screen is of a device, so there is nothing to put a frame around. */
  readonly canFrame: boolean;
}): ReactElement {
  const { settings, canFrame } = props;
  return (
    <>
      <Tabs
        label="Zoom"
        segmented
        small
        items={zooms}
        active={settings.zoom}
        onSelect={settings.setZoom}
      />
      {canFrame ? (
        <IconButton
          label="Frame"
          tooltip="Draw the device around its screen"
          aria-pressed={settings.framed}
          onClick={settings.toggleFramed}
        >
          Frame
        </IconButton>
      ) : null}
    </>
  );
}
