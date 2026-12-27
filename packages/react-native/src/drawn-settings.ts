import { createElement, Fragment, useEffect, useState, type ReactNode } from 'react';

import { nativeModule, read } from './native-module.ts';

/**
 * Tells the CLI what the story on screen is drawn in, each time React has drawn it: the CLI changes
 * the simulator while the app runs, and a screenshot taken before a slow story has followed would
 * show the settings before (ADR 0065).
 */
export const settingsEvent = 'targus/settings';

/** The `targus/settings` payload; null for what the app cannot tell. */
export interface DrawnSettings {
  readonly appearance: string | null;
  readonly fontScale: number | null;
  /** The story has set the appearance itself, and keeps it whatever the device is set to. */
  readonly ownAppearance?: true;
}

/** The events behind React Native's `Appearance` and `Dimensions`. */
const appearanceChanged = 'appearanceChanged';
const dimensionsChanged = 'didUpdateDimensions';

const appearanceIn = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function fontScaleIn(dimensions: unknown): number | null {
  const fontScale = read(read(dimensions, 'window'), 'fontScale');
  return typeof fontScale === 'number' ? fontScale : null;
}

/** Call `module[method]`, or answer null when there is no such thing. */
function ask(module: unknown, method: string, ...args: unknown[]): unknown {
  const called = read(module, method);
  return typeof called === 'function' ? (Reflect.apply(called, module, args) as unknown) : null;
}

let current: DrawnSettings | null = null;

interface Listener {
  readonly draw: (settings: DrawnSettings) => void;
  /** The story will be mounted anew for the next `draw`. */
  readonly remount: () => void;
  readonly takeDown: () => void;
}
const listeners = new Set<Listener>();

function change(settings: Partial<DrawnSettings>): void {
  const before = current?.fontScale;
  current = { appearance: null, fontScale: null, ...current, ...settings };
  if (current.fontScale !== before) for (const { remount } of listeners) remount();
  for (const { draw } of listeners) draw(current);
}

/** Show nothing in place of the story on screen, until it has another `mountKey`. */
export function takeDownStory(): void {
  for (const { takeDown } of listeners) takeDown();
}

/** The story on screen has set the appearance itself, which is told each time, or no longer has. */
export function setOwnAppearance(isOwn: boolean): void {
  const { appearance, fontScale } = currentSettings();
  if (!isOwn && current?.ownAppearance !== true) return;
  current = { appearance, fontScale, ...(isOwn ? { ownAppearance: true } : {}) };
  // Not at once: a decorator may set it while React renders the story.
  void Promise.resolve().then(() => {
    for (const { draw } of listeners) draw(currentSettings());
  });
}

/**
 * What the app's JavaScript knows the settings to be, followed from the first call on. React
 * Native's own listeners hear of a change in the same turn, whichever comes first, so a render that
 * a change of ours asks for has the story's in it.
 */
function currentSettings(): DrawnSettings {
  if (current !== null) return current;
  const appearance = nativeModule('Appearance');
  const device: unknown = ask(nativeModule('DeviceInfo'), 'getConstants');
  const settings = {
    appearance: appearanceIn(ask(appearance, 'getColorScheme')),
    fontScale: fontScaleIn(read(device, 'Dimensions')),
  };
  current = settings;
  // The object behind React Native's `DeviceEventEmitter`, which its native code looks up here too.
  const emitter = read(globalThis, '__rctDeviceEventEmitter');
  ask(emitter, 'addListener', appearanceChanged, (event: unknown) => {
    change({ appearance: appearanceIn(read(event, 'colorScheme')) });
  });
  ask(emitter, 'addListener', dimensionsChanged, (event: unknown) => {
    change({ fontScale: fontScaleIn(event) });
  });
  // The native module keeps a change to itself until somebody has said that they listen.
  ask(appearance, 'addListener', appearanceChanged);
  return settings;
}

export interface SettingsReporterProps {
  readonly storyId: string;
  /** Changes when Storybook has the story mounted anew. */
  readonly mountKey: string | null;
  /** Always the same function: a new one is told again. */
  readonly report: (settings: DrawnSettings) => void;
  /** Told right before the story is mounted anew for another text size. The same function, too. */
  readonly onRemount: (storyId: string) => void;
  readonly children?: ReactNode;
}

/**
 * Around the story during a capture. A change of a setting renders this together with what else in
 * the app follows it, so its effect runs once that has all been drawn. State, and not
 * `useSyncExternalStore`: React would draw that first and the text size of the story later.
 *
 * Another text size mounts the story anew. React Native would draw its texts larger, but keep the old
 * measurements of those that a story moves to another place as it follows the size (ADR 0042).
 */
export function SettingsReporter(props: SettingsReporterProps): ReactNode {
  const { storyId, mountKey, report, onRemount, children } = props;
  const [settings, setSettings] = useState(currentSettings);
  const [takenDown, setTakenDown] = useState<{ readonly mountKey: string | null }>();
  const isShown = takenDown?.mountKey !== mountKey;
  useEffect(() => {
    const listener = {
      draw: setSettings,
      remount: () => {
        if (isShown) onRemount(storyId);
      },
      takeDown: () => {
        setTakenDown({ mountKey });
      },
    };
    listeners.add(listener);
    setSettings(currentSettings());
    return () => {
      listeners.delete(listener);
    };
  }, [storyId, mountKey, isShown, onRemount]);
  useEffect(() => {
    report(settings);
  }, [report, settings]);
  return isShown ? createElement(Fragment, { key: String(settings.fontScale) }, children) : null;
}
