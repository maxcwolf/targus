import type { ReactElement } from 'react';

import { useIsPhone } from '../../components/breakpoints.ts';
import { IconButton } from '../../components/IconButton.tsx';
import { SettingsIcon } from '../../components/icons.tsx';
import { Menu, MenuChoice } from '../../components/Menu.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import type { CanvasSettings } from './useCanvasSettings.ts';

const zooms = [
  { id: 'fit', label: 'Fit', tooltip: 'As large as the window allows' },
  { id: 'actual', label: '100%', tooltip: 'The size on the device' },
] as const;

const frames = [
  { id: 'show', label: 'Show' },
  { id: 'hide', label: 'Hide' },
] as const;

interface CaptureToolsProps {
  readonly settings: CanvasSettings;
  /** False when nothing on screen is of a device, so there is nothing to put a frame around. */
  readonly canFrame: boolean;
}

/** Where there is no row to spare for them: in a menu. */
function CaptureMenu({ settings, canFrame }: CaptureToolsProps): ReactElement {
  const { framed } = settings;
  return (
    <Menu label={canFrame ? 'Zoom and frame' : 'Zoom'} trigger={<SettingsIcon />}>
      <MenuChoice label="Zoom" options={zooms} value={settings.zoom} onChange={settings.setZoom} />
      {canFrame ? (
        <MenuChoice
          label="Device frame"
          options={frames}
          value={framed ? 'show' : 'hide'}
          onChange={(id) => {
            if ((id === 'show') !== framed) settings.toggleFramed();
          }}
        />
      ) : null}
    </Menu>
  );
}

/** The captures' zoom, and whether a device is drawn around them. */
export function CaptureTools(props: CaptureToolsProps): ReactElement {
  const { settings, canFrame } = props;
  if (useIsPhone()) return <CaptureMenu {...props} />;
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
