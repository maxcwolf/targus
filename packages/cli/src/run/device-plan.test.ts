import { describe, expect, it } from 'vitest';

import type { Simulators } from '../adapters/simulators.adapter.ts';
import {
  checkDeviceFamily,
  describePlan,
  findDeviceType,
  planDevice,
  simulatorsThatFit,
} from './device-plan.ts';
import { fakeRuntime, fakeSimulators } from './this-mac.fake.ts';

const none: Simulators = { ...fakeSimulators, runtimes: [] };
const phone = findDeviceType(fakeSimulators, 'iPhone 16');
const pad = findDeviceType(fakeSimulators, 'iPad mini (A17 Pro)');

describe('findDeviceType', () => {
  it('ignores case, and never guesses', () => {
    expect(findDeviceType(fakeSimulators, 'iphone 16')).toBe(phone);
    expect(() => findDeviceType(fakeSimulators, 'iPad mini')).toThrow(
      'no simulator type is called "iPad mini": use "iPad mini (A17 Pro)" or ' +
        '"iPad mini (6th generation)"',
    );
    expect(() => findDeviceType(fakeSimulators, 'Pixel 9')).toThrow(
      'no simulator type is called "Pixel 9": use "iPhone 16" or "iPhone 17"',
    );
    expect(() => findDeviceType(none, 'Pixel 9')).toThrow('install one with `xcodebuild');
  });
});

describe('checkDeviceFamily', () => {
  it('refuses a device the app was not built for, and trusts an app that does not say', () => {
    expect(() => {
      checkDeviceFamily('A.app', [1], pad);
    }).toThrow(/^A.app does not support iPad \(UIDeviceFamily\): iPad mini \(A17 Pro\) would show/);
    expect(() => {
      checkDeviceFamily('A.app', [2], phone);
    }).toThrow(/^A.app supports only iPad .* or remove iPhone 16$/);
    checkDeviceFamily('A.app', [1, 2], pad);
    checkDeviceFamily('A.app', null, pad);
  });
});

const plan = (wishes: Partial<Parameters<typeof planDevice>[2]>, all = fakeSimulators) => {
  const { runtime, warning } = planDevice(all, phone, {
    ...{ baseline: null, refusedFrom: null },
    ...wishes,
  });
  return [runtime.name, warning];
};

describe('planDevice', () => {
  it.each([
    [
      'the config, whatever the baseline',
      { configured: 'ios 26.0', baseline: 'iOS 26.2' },
      'iOS 26.0',
    ],
    ['the config, without its first word', { configured: '26.0', baseline: null }, 'iOS 26.0'],
    ['the baseline', { baseline: 'iOS 26.0' }, 'iOS 26.0'],
    ['the newest without a baseline', {}, 'iOS 26.2'],
    ['the newest that launches the app', { refusedFrom: 27 }, 'iOS 26.2'],
  ])('takes the iOS version of %s', (_of, wishes, expected) => {
    expect(plan(wishes)).toEqual([expected, null]);
  });

  it('warns when the iOS version of the baseline cannot be had', () => {
    expect(plan({ baseline: 'iOS 25.1' })).toEqual([
      'iOS 26.2',
      'the baseline was captured on iOS 25.1, which this Mac cannot use for iPhone 16: using ' +
        'iOS 26.2. Text and shadows may differ in every story',
    ]);
  });

  it('knows iOS 18.3 by its name, whose version says 18.3.1', () => {
    const runtime = { ...fakeRuntime('18.3', 'iPhone 16'), version: '18.3.1' };
    const all = { ...fakeSimulators, runtimes: [runtime] };

    expect(plan({ configured: '18.3' }, all)).toEqual(['iOS 18.3', null]);
  });

  it('warns about a configured iOS version that does not launch the app, and keeps it', () => {
    expect(plan({ configured: 'iOS 26.2', refusedFrom: 26 })).toEqual([
      'iOS 26.2',
      'iPhone 16 (iOS 26.2) does not launch this app, which has no UIApplicationSceneManifest',
    ]);
    expect(plan({ configured: 'iOS 26.2', refusedFrom: 27 })).toEqual(['iOS 26.2', null]);
  });

  it('tells two runtimes of the same name apart by the devices they have', () => {
    const runtimes = [
      fakeRuntime('27.2', 'iPhone 17'),
      fakeRuntime('27.2', 'iPhone 16', 'iPhone 17'),
    ];
    const all = { ...fakeSimulators, runtimes };

    expect(planDevice(all, phone, { baseline: null, refusedFrom: null }).runtime).toBe(runtimes[1]);
  });

  it('says what is installed when nothing will do', () => {
    expect(() => plan({ configured: 'iOS 18.0' })).toThrow(
      'iPhone 16 needs a runtime this Mac does not have for it: iOS 18.0. ' +
        'Installed: iOS 26.0, iOS 26.2',
    );
    expect(() => plan({}, none)).toThrow(/no iOS version that iPhone 16 runs on.*Installed: none$/);
    expect(() => plan({ refusedFrom: 26 })).toThrow(/^iOS 26 does not launch this app/);
  });
});

describe('describePlan', () => {
  const devices = [phone, pad, phone].map((type) => ({ type, runtime: fakeRuntime('26.0') }));
  const mac = { cores: 16, memoryGb: 48 };
  const line = (count: number, simulators: number, overrides: object = {}) =>
    describePlan({
      ...{ devices: devices.slice(0, count), simulators, machine: mac, isCi: false },
      ...overrides,
    });
  const [first, second] = ['iPhone 16 (iOS 26.0)', 'iPad mini (A17 Pro) (iOS 26.0)'];

  it('says what is captured when, and on a big Mac how to have it faster', () => {
    expect(line(1, 1)).toEqual([`capturing ${first}`]);
    expect(line(2, 1)).toEqual([
      `capturing ${first}, then ${second} (--simulators 2 captures two at once)`,
    ]);
    expect(line(2, 1, { isCi: true })).toEqual([`capturing ${first}, then ${second}`]);
    expect(line(2, 1, { machine: { cores: 4, memoryGb: 48 } })).toHaveLength(1);
    expect(line(3, 2)).toEqual([`capturing ${first} and ${second}, then ${first}`]);
  });

  it('warns when the Mac may be too small', () => {
    expect([simulatorsThatFit(mac), simulatorsThatFit({ cores: 3, memoryGb: 7 })]).toEqual([4, 1]);
    expect(line(2, 2, { machine: { cores: 3, memoryGb: 7 } })[1]).toBe(
      'warning: this Mac may be too small for 2 simulators at once: captures can become unstable',
    );
  });
});
