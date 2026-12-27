import { useEffect, useState, type ReactNode } from 'react';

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
const listeners = new Set<(settings: DrawnSettings) => void>();

function change(settings: Partial<DrawnSettings>): void {
  current = { appearance: null, fontScale: null, ...current, ...settings };
  for (const listener of listeners) listener(current);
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
  /** Always the same function: a new one is told again. */
  readonly report: (settings: DrawnSettings) => void;
  readonly children?: ReactNode;
}

/**
 * Around the story during a capture. A change of a setting renders this together with what else in
 * the app follows it, so its effect runs once that has all been drawn. State, and not
 * `useSyncExternalStore`: React would draw that first and the text size of the story later.
 */
export function SettingsReporter({ report, children }: SettingsReporterProps): ReactNode {
  const [settings, setSettings] = useState(currentSettings);
  useEffect(() => {
    listeners.add(setSettings);
    setSettings(currentSettings());
    return () => {
      listeners.delete(setSettings);
    };
  }, []);
  useEffect(() => {
    report(settings);
  }, [report, settings]);
  return children;
}
