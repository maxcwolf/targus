import type { DeviceType, SimulatorRuntime, Simulators } from '../adapters/simulators.adapter.ts';
import type { Machine } from './device-plan.ts';
import type { PrepareDeps } from './prepare-target.ts';

const type = (name: string): DeviceType => ({
  name,
  identifier: `type.${name}`,
  productFamily: name.startsWith('iPad') ? 'iPad' : 'iPhone',
  bundlePath: `/types/${name}`,
});

/** Test-only: a simulator runtime called `iOS <version>` for these device types. */
export const fakeRuntime = (version: string, ...types: readonly string[]): SimulatorRuntime => ({
  name: `iOS ${version}`,
  identifier: `runtime.iOS-${version}-${types.length}`,
  version,
  isAvailable: true,
  supportedDeviceTypes: types.map((name) => ({ name })),
});

const usual = ['iPhone 16', 'iPhone 17', 'iPad mini (A17 Pro)', 'iPad mini (6th generation)'];

/** Test-only: what `simctl list` says of a Mac with two iOS versions and no simulators yet. */
export const fakeSimulators: Simulators = {
  devicetypes: [...usual, 'iPhone 6s'].map(type),
  runtimes: [fakeRuntime('26.0', ...usual), fakeRuntime('26.2', ...usual)],
  devices: {},
};

/** Test-only: a Mac with `fakeSimulators`, and an app for iPhone and iPad. */
export const fakeMac: Omit<PrepareDeps, 'exec'> & { readonly machine: Machine } = {
  findSimulator: (udid) => Promise.resolve({ udid, name: 'iPhone 16' }),
  readSimulators: () => Promise.resolve(fakeSimulators),
  checkApp: (_app, bundleId) => Promise.resolve(bundleId ?? 'co.example'),
  readAppPlatforms: () => Promise.resolve({ families: [1, 2], refusedFrom: null }),
  checkAndroid: ({ bundleId = 'co.example' }) =>
    Promise.resolve({
      ...{ serial: 'emulator-5554', name: 'Pixel 7', bundleId, notes: ['beta'] },
      isDebugBuild: false,
    }),
  checkStorybook: () => Promise.resolve(),
  machine: { cores: 4, memoryGb: 16 },
};
