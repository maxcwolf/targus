import type { ReactElement } from 'react';

import type { CanvasSettings } from './useCanvasSettings.ts';

const zooms = [
  { id: 'fit', label: 'Fit', title: 'As large as the window allows' },
  { id: 'actual', label: '100%', title: 'The size on the device' },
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
      <div className="segmented small" role="group" aria-label="Zoom">
        {zooms.map(({ id, label, title }) => (
          <button
            key={id}
            type="button"
            className="segment"
            title={title}
            aria-pressed={settings.zoom === id}
            onClick={() => {
              settings.setZoom(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {canFrame ? (
        <button
          type="button"
          className="icon-button"
          title="Draw the device around its screen"
          aria-pressed={settings.framed}
          onClick={settings.toggleFramed}
        >
          Frame
        </button>
      ) : null}
    </>
  );
}
