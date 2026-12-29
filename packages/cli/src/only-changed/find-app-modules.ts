import type { Appearance, ContentSize } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import type { SimulatorInfo } from '../adapters/simctl-device-list.ts';
import { withCaptureFacts, type Timing } from './capture-modules.ts';
import { findOrExplain, type FoundModules } from './module-list.ts';
import { readAppModules } from './read-app-modules.ts';

interface SimulatorSettings extends Timing {
  readonly appearance: Appearance;
  /** What a story is also captured in unless it says so itself. */
  readonly appearances?: readonly Appearance[];
  readonly contentSizes?: readonly ContentSize[];
}

/** What the app was bundled from, and the simulator that shows it (ADR 0064). */
export async function findAppModules(
  options: SimulatorSettings,
  appPath: string,
  simulator: SimulatorInfo | null,
  exec: Exec,
): Promise<FoundModules> {
  if (simulator?.runtime == null || simulator.deviceType === null) {
    return { missing: 'simctl does not say which simulator this is and which system it has' };
  }
  const { appearance, appearances = [], contentSizes = [] } = options;
  const found = await findOrExplain(() => readAppModules(appPath, exec));
  return withCaptureFacts(found, options, {
    simulator: simulator.deviceType,
    'system of the simulator': simulator.runtime,
    appearance,
    'list of appearances': appearances.join(', ') || 'none',
    'list of text sizes': contentSizes.join(', ') || 'none',
  });
}
