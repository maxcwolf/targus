import { describe, expect, it } from 'vitest';

import type { ProjectConfig } from '../project-config.ts';
import {
  resolveCaptureTargets,
  resolveChecks,
  resolveTargets,
  withConfiguredNames,
  type TargetFlags,
} from './run-targets.ts';

const apk = 'build/app-release.apk';
const android = { app: '/repo/app.apk', device: 'Pixel_7' };
const ios = { app: '/repo/App.app', udid: 'SIM' };
const devices = [{ name: 'iPhone 16' }, { name: 'iPad mini (A17 Pro)', target: 'ipad' }];
const listed: ProjectConfig = { platforms: { ios: { app: ios.app, devices }, android } };
const only: ProjectConfig = { platforms: { android } };
const all: ProjectConfig = { platforms: { ios, android, web: { storybook: 'sb' } } };

/** What a run captures, as `<platform> <app>`. */
const captured = (flags: TargetFlags, config: ProjectConfig | null = null): string[] =>
  resolveTargets(flags, config).map((target) =>
    'app' in target ? `${target.kind} ${target.app}` : target.kind,
  );

describe('the Android target of a run', () => {
  it('is the APK of --app, without a config or --platform', () => {
    expect(resolveTargets({ app: apk }, null)).toEqual([
      { kind: 'android', app: apk, appearance: 'light' },
    ]);
    expect(resolveCaptureTargets({ app: apk, device: 'Pixel_7' }, null)).toEqual({
      ...{ kind: 'android', app: apk, appearance: 'light', device: 'Pixel_7' },
    });
  });

  it('comes from the config, flags over the file, after iOS and before the web', () => {
    expect(captured({}, all)).toEqual(['ios /repo/App.app', 'android /repo/app.apk', 'web']);
    expect(
      resolveTargets(
        { device: 'Pixel_9', bundleId: 'co.x', appearance: 'dark', target: 'night' },
        { platforms: { android: { ...android, appearances: ['dark'], contentSizes: ['ax5'] } } },
      ),
    ).toEqual([
      {
        ...{ kind: 'android', app: '/repo/app.apk', appearance: 'dark', device: 'Pixel_9' },
        ...{ appearances: ['dark'], contentSizes: ['ax5'], bundleId: 'co.x', buildTarget: 'night' },
      },
    ]);
  });

  it('takes only an APK from --app when both platforms are captured', () => {
    expect(captured({ app: apk }, all)).toEqual(['ios /repo/App.app', `android ${apk}`, 'web']);
    expect(captured({ app: 'B.app' }, all)).toEqual(['ios B.app', 'android /repo/app.apk', 'web']);
  });

  it('is run again alone by --device, when nothing else could be meant', () => {
    expect(captured({ device: 'Pixel_9' }, only)).toEqual(['android /repo/app.apk']);
    expect(captured({ device: 'Pixel_9', app: apk }, all)).toEqual([`android ${apk}`]);
    expect(captured({ device: 'Pixel_9', platforms: ['android'] }, all)).toHaveLength(1);
  });

  it.each([
    ['iPhone 16', 'ios /repo/App.app'],
    ['ipad', 'ios /repo/App.app'],
    ['pixel 7', 'android /repo/app.apk'],
  ])('leaves out the platform whose device in the config is not %s', (device, target) => {
    expect(captured({ device }, listed)).toEqual([target]);
  });
});

describe('flags that Android does not go with', () => {
  it.each<[TargetFlags, ProjectConfig | null, string]>([
    [{ platforms: ['android'] }, null, 'pass --app <file.apk> for android, or set platforms.andr'],
    [{ app: apk }, { platforms: { ios } }, '--app is for android, and the targus config names on'],
    [{ app: 'B.app' }, only, '--app is for ios, and the targus config names only android'],
    [{ udid: 'SIM' }, only, '--udid is for ios, and the targus config names only android'],
    [{ app: apk, simulators: 2, platforms: ['android'] }, null, '--simulators is for ios, and'],
    [{ device: 'Pixel_9' }, all, '--device Pixel_9 could be an iOS simulator or an Android emul'],
    [{ bundleId: 'co.x' }, all, '--bundle-id is for one app: add --platform ios or --platform a'],
    [{ device: 'Pixel_7', platforms: ['ios', 'android'] }, all, '--device Pixel_7 could be an'],
    [{ deviceName: 'X' }, all, '--device-name names one device'],
  ])('are refused: %j', (flags, config, message) => {
    expect(() => resolveTargets(flags, config)).toThrow(message);
  });
});

describe('the checks and names of Android', () => {
  it('are kept apart like those of iOS', () => {
    const dark: ProjectConfig = { platforms: { android: { ...android, appearance: 'dark' } } };
    expect(resolveChecks({}, dark)).toEqual([{ platform: 'android', target: 'dark' }]);
    expect(resolveChecks({ platforms: ['android'] }, null)).toEqual([
      { platform: 'android', target: '' },
    ]);
  });

  it('are those of the config for a capture that was made before', () => {
    const configured = { android: { target: 'tablet', deviceName: 'Tablet' } };
    expect(withConfiguredNames({ kind: 'dir', dir: 'x', configured }, 'android')).toEqual({
      ...{ kind: 'dir', dir: 'x', deviceName: 'Tablet', buildTarget: 'tablet' },
    });
  });
});
