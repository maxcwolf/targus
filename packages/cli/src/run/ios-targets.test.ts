import { describe, expect, it } from 'vitest';

import type { ProjectConfig } from '../project-config.ts';
import {
  resolveCaptureTargets,
  resolveChecks,
  resolveTargets,
  type TargetFlags,
} from './run-targets.ts';

const phone = { name: 'iPhone 16' };
const pad = { name: 'iPad mini (A17 Pro)', target: 'ipad' };

const withDevices = (devices: object[], settings: object = {}): ProjectConfig => ({
  platforms: { ios: { app: 'A.app', devices, ...settings } as object, web: { storybook: 'sb' } },
});
const several = withDevices([phone, pad]);

/** What a run captures, as `<simulator> <target>`; web by its name. */
function captured(flags: TargetFlags, config: ProjectConfig | null = several): string[] {
  return resolveTargets(flags, config).map((target) => {
    if (target.kind !== 'ios') return target.kind;
    const { simulator } = target;
    const name = 'udid' in simulator ? simulator.udid : simulator.device;
    return [name, target.buildTarget].filter(Boolean).join(' ');
  });
}

describe('the devices of a run', () => {
  it('are all of the config, and keep their targets in any order', () => {
    expect(captured({})).toEqual(['iPhone 16', 'iPad mini (A17 Pro) ipad', 'web']);
    expect(captured({}, withDevices([pad, phone]))).toEqual([
      'iPad mini (A17 Pro) ipad',
      'iPhone 16',
      'web',
    ]);
  });

  it('are the one --device names, by target or name, and then nothing else', () => {
    expect(captured({ device: 'ipad' })).toEqual(['iPad mini (A17 Pro) ipad']);
    expect(captured({ device: 'iphone 16' })).toEqual(['iPhone 16']);
    expect(captured({ device: 'iPad' })).toEqual(['iPad mini (A17 Pro) ipad']);
    expect(captured({ device: 'ipad', platforms: ['ios', 'web'] })).toHaveLength(2);
  });

  it('can be another one, under the target of the only one or one of its own', () => {
    expect(captured({ device: 'iPhone 17', target: 'pro' })).toEqual(['iPhone 17 pro']);
    expect(captured({ device: 'iPad Air' }, withDevices([pad]))).toEqual(['iPad Air ipad']);
  });

  it('need no config', () => {
    expect(captured({ device: 'iPhone 16', app: 'B.app' }, null)).toEqual(['iPhone 16']);
    expect(() => captured({ app: 'B.app' }, null)).toThrow('pass --device, or --from-capture');
  });

  it('have the iOS version of the config', () => {
    const [target] = resolveTargets({}, withDevices([phone], { runtime: 'iOS 26.0' }));

    expect(target).toMatchObject({ simulator: { device: 'iPhone 16', runtime: 'iOS 26.0' } });
  });

  it('can be on a simulator of the user', () => {
    expect(captured({ udid: 'SIM', device: 'ipad' })).toEqual(['SIM ipad']);
    expect(captured({ udid: 'SIM' }, withDevices([pad]))).toEqual(['SIM ipad', 'web']);
  });
});

describe('flags that contradict the devices', () => {
  it.each<[TargetFlags, ProjectConfig, RegExp]>([
    [{ udid: 'SIM' }, several, /^--udid is one simulator.*pass --device too$/],
    [{ udid: 'SIM', device: 'x' }, several, /^the config has no device "x": use .* or "ipad"$/],
    [
      { device: 'iPhone 17' },
      several,
      /^the config has no device "iPhone 17": use "iPhone 16" or "ipad", or add --target to capture/,
    ],
    [{ udid: 'SIM', simulators: 2 }, withDevices([pad]), /^--udid is one simulator: leave --sim/],
    [{ udid: 'SIM', device: 'ipad' }, withDevices([pad]), /leave --device out$/],
    [{ target: 'x', platforms: ['ios'] }, several, /^--target is for one device/],
    [{ deviceName: 'x', platforms: ['ios'] }, several, /^--device-name is for one device/],
    [{ appearance: 'dark' }, several, /^--appearance would mix light and dark images/],
    [{ device: 'ipad', appearance: 'dark' }, several, /^--appearance would mix/],
    [{ device: 'ipad', platforms: ['web'] }, several, /^--device is for ios, and --platform names/],
    [{ device: 'ipad', storybook: 'sb' }, several, /^--storybook is for web, and --device names/],
    [{ device: 'ipad', fromCapture: 'x' }, several, /^--device names what to capture/],
  ])('are refused: %j', (flags, config, message) => {
    expect(() => resolveTargets(flags, config)).toThrow(message);
  });

  it('are fine when they say what the config says', () => {
    const dark = withDevices([phone, pad], { appearance: 'dark' });

    expect(captured({ appearance: 'dark' }, dark)).toHaveLength(3);
  });
});

describe('the devices of `targus capture`', () => {
  it('are all of the config, or the one --device names', () => {
    expect(resolveCaptureTargets({ platforms: ['ios'] }, several)).toHaveLength(2);
    expect(resolveCaptureTargets({ device: 'ipad' }, several)).toMatchObject([
      { buildTarget: 'ipad' },
    ]);
  });
});

describe('the checks of several devices', () => {
  it('are one each, and dark without a target of its own', () => {
    expect(resolveChecks({}, several).map(({ platform, target }) => [platform, target])).toEqual([
      ['ios', ''],
      ['ios', 'ipad'],
      ['web', ''],
    ]);
    const dark = withDevices([phone, pad], { appearance: 'dark' });
    expect(resolveChecks({ platforms: ['ios'] }, dark).map(({ target }) => target)).toEqual([
      'dark',
      'ipad',
    ]);
    expect(resolveChecks({ platforms: ['ios'], target: 'x' }, several)).toHaveLength(1);
  });
});
