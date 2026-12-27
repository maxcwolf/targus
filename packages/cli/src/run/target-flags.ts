import { TargusError, type Appearance } from '@targus/core';

import type { Viewport } from '../adapters/chromium.adapter.ts';
import type { IosConfig } from '../ios-config.ts';
import type { CapturePlatformName } from '../project-config.ts';

/** The flags that say what to capture, before the project config fills the gaps (ADR 0038). */
export interface TargetFlags {
  readonly platforms?: readonly CapturePlatformName[];
  readonly fromCapture?: string;
  readonly deviceName?: string;
  readonly target?: string;
  readonly udid?: string;
  /** `--device`: one device, by its target or name in the config, or any simulator type. */
  readonly device?: string;
  readonly simulators?: number;
  readonly app?: string;
  readonly appearance?: Appearance;
  readonly bundleId?: string;
  readonly storybook?: string;
  readonly viewport?: Viewport;
  readonly pixelRatio?: number;
  readonly concurrency?: number;
  readonly filter?: string;
  readonly limit?: number;
}

/** Copy `value` under `key` only when it is set, for exact optional properties. */
export function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

/** What a capture is called: flags over the file. */
export function names(flags: TargetFlags, settings: Pick<IosConfig, 'deviceName' | 'target'>) {
  return {
    ...optional('deviceName', flags.deviceName ?? settings.deviceName),
    ...optional('buildTarget', flags.target ?? settings.target),
  };
}

export function refuse(message: string): never {
  throw new TargusError('bad_request', message);
}
