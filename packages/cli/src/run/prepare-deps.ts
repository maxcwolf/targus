import { execFileBuffer } from '../adapters/exec.adapter.ts';
import { findSimulator } from '../adapters/find-simulator.adapter.ts';
import { readSimulators } from '../adapters/simulators.adapter.ts';
import { appDeviceFamilies, checkAppBundle, firstIosRefusing } from '../capture/app-bundle.ts';
import { checkStorybook } from '../capture/storybook-dir.ts';
import type { PrepareDeps } from './prepare-target.ts';

/** This Mac: its simulators, and the app and the Storybook on its disk. */
export const defaultPrepareDeps: PrepareDeps = {
  exec: execFileBuffer,
  findSimulator,
  readSimulators,
  checkApp: (app, bundleId, exec) => checkAppBundle(app, { exec, bundleId }),
  readAppPlatforms: async (app, exec) => ({
    families: await appDeviceFamilies(app, exec),
    refusedFrom: await firstIosRefusing(app, exec),
  }),
  checkStorybook,
};
