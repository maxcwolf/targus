import { describe, expect, it } from 'vitest';

import type { ProjectConfig } from '../project-config.ts';
import {
  iosCaptureSettings,
  resolveCaptureTarget,
  resolveChecks,
  resolveTargets,
  withConfiguredNames,
  type TargetFlags,
} from './run-targets.ts';

const both: ProjectConfig = {
  platforms: {
    ios: { app: '/repo/App.app', udid: 'CFG', appearance: 'dark', deviceName: 'iPhone 16' },
    web: { storybook: '/repo/storybook-static', viewport: { width: 800, height: 600 } },
  },
};

describe('resolveTargets', () => {
  it('keeps the flag-only iOS run as it was', () => {
    expect(resolveTargets({ udid: 'SIM', app: 'A.app' }, null)).toEqual([
      { kind: 'ios', udid: 'SIM', app: 'A.app', appearance: 'light' },
    ]);
    expect(() => resolveTargets({}, null)).toThrow(
      'pass --udid and --app, or --from-capture <dir>',
    );
    expect(() => resolveTargets({ udid: 'SIM' }, null)).toThrow(/^pass --app, or --from-capture/);
    expect(() => resolveCaptureTarget({ udid: 'SIM' }, null)).toThrow(/^pass --app$/);
  });

  it('runs every configured platform, flags over the file', () => {
    expect(resolveTargets({ udid: 'SIM', pixelRatio: 2, concurrency: 3 }, both)).toEqual([
      {
        kind: 'ios',
        udid: 'SIM',
        app: '/repo/App.app',
        appearance: 'dark',
        deviceName: 'iPhone 16',
      },
      {
        kind: 'web',
        storybook: '/repo/storybook-static',
        viewport: { width: 800, height: 600 },
        pixelRatio: 2,
        concurrency: 3,
      },
    ]);
  });

  it('picks platforms with --platform and applies the web defaults', () => {
    expect(
      resolveTargets({ platforms: ['web'], storybook: 'sb', deviceName: 'chromium' }, null),
    ).toEqual([
      {
        kind: 'web',
        storybook: 'sb',
        viewport: { width: 1200, height: 900 },
        pixelRatio: 1,
        deviceName: 'chromium',
      },
    ]);
    expect(resolveTargets({ platforms: ['ios'], bundleId: 'co.x' }, both)).toEqual([
      expect.objectContaining({ kind: 'ios', bundleId: 'co.x' }),
    ]);
  });
});

describe('resolveTargets variants of every story', () => {
  it('takes them from the config, and hands them to the capture', () => {
    const variants = { appearances: ['light', 'dark'], contentSizes: ['ax5'] } as const;
    const ios = { app: 'A.app', udid: 'SIM' };
    const target = resolveCaptureTarget(
      {},
      {
        platforms: {
          ios: {
            ...ios,
            appearances: [...variants.appearances],
            contentSizes: [...variants.contentSizes],
          },
        },
      },
    );

    if (target.kind !== 'ios') throw new Error('expected an iOS target');
    expect(iosCaptureSettings(target)).toEqual({ ...ios, appearance: 'light', ...variants });
  });
});

describe('resolveTargets refusals', () => {
  it('needs a Storybook for web', () => {
    expect(() => resolveTargets({ platforms: ['web'] }, null)).toThrow(
      'pass --storybook <dir or url> for web, or set platforms.web.storybook in the targus config',
    );
  });

  it('refuses one --device-name for several platforms', () => {
    expect(() => resolveTargets({ deviceName: 'X' }, both)).toThrow(
      /--device-name names one device/,
    );
  });

  it('loads one capture directory, remembering the platform asked for', () => {
    expect(resolveTargets({ fromCapture: 'cap', deviceName: 'D' }, both)).toEqual([
      { kind: 'dir', dir: 'cap', deviceName: 'D', configured: both.platforms },
    ]);
    expect(resolveTargets({ fromCapture: 'cap', platforms: ['web'] }, null)).toEqual([
      { kind: 'dir', dir: 'cap', platform: 'web' },
    ]);
    expect(() => resolveTargets({ fromCapture: 'cap', platforms: ['ios', 'web'] }, null)).toThrow(
      '--from-capture loads one capture: pass one --platform',
    );
  });
});

describe('the platform of a run that does not name one', () => {
  const web: ProjectConfig = { platforms: { web: { storybook: 'sb' } } };
  const ios: ProjectConfig = { platforms: { ios: { app: 'A.app', udid: 'CFG' } } };
  const platforms = (flags: TargetFlags, config: ProjectConfig | null = null) =>
    resolveTargets(flags, config).map(({ kind }) => kind);

  it('is the one its flags are for, when the config names none either', () => {
    expect(platforms({ storybook: 'sb' })).toEqual(['web']);
    expect(platforms({ udid: 'SIM', app: 'A.app' })).toEqual(['ios']);
    expect(platforms({ udid: 'SIM', app: 'A.app', storybook: 'sb' })).toEqual(['ios', 'web']);
    expect(resolveCaptureTarget({ storybook: 'sb' }, null)).toMatchObject({ kind: 'web' });
  });

  it('is what the config names, and a flag for the other one is refused', () => {
    expect(() => platforms({ udid: 'SIM' }, web)).toThrow(
      '--udid is for ios, and the targus config names only web: pass --platform ios, or leave ' +
        '--udid out',
    );
    expect(() => platforms({ storybook: 'sb' }, ios)).toThrow(/^--storybook is for web, and/);
    expect(() => resolveCaptureTarget({ storybook: 'sb' }, ios)).toThrow(/^--storybook is for web/);
  });

  it('refuses a flag of another platform than --platform names', () => {
    expect(() => platforms({ platforms: ['web'], storybook: 'sb', udid: 'SIM' })).toThrow(
      '--udid is for ios, and --platform names only web',
    );
  });
});

describe('withConfiguredNames', () => {
  const config: ProjectConfig = {
    platforms: { ios: { target: 'ipad', deviceName: 'iPad' }, web: { target: 'wide' } },
  };
  const namesOf = (flags: TargetFlags, platform: 'ios' | 'web' | 'android') => {
    const [target] = resolveTargets({ fromCapture: 'cap', ...flags }, config);
    if (target?.kind !== 'dir') throw new Error('expected a directory');
    const { deviceName, buildTarget } = withConfiguredNames(target, platform);
    return [deviceName, buildTarget];
  };

  it('are the names of the platform the capture is of, where a flag gives none', () => {
    expect(namesOf({}, 'ios')).toEqual(['iPad', 'ipad']);
    expect(namesOf({}, 'web')).toEqual([undefined, 'wide']);
    expect(namesOf({}, 'android')).toEqual([undefined, undefined]);
    expect(namesOf({ target: 'mini', deviceName: 'iPad mini' }, 'ios')).toEqual([
      'iPad mini',
      'mini',
    ]);
  });
});

describe('--from-capture with a choice of stories', () => {
  it.each([{ filter: 'red' }, { limit: 3 }])('refuses %j, which it would ignore', (flags) => {
    expect(() => resolveTargets({ fromCapture: 'cap', ...flags }, null)).toThrow(
      /^--(filter|limit) chooses what is captured, and --from-capture publishes everything/,
    );
  });
});

describe('resolveCaptureTarget', () => {
  it('captures the one platform asked for or configured', () => {
    expect(resolveCaptureTarget({ udid: 'SIM', app: 'A.app' }, null)).toMatchObject({
      kind: 'ios',
    });
    expect(resolveCaptureTarget({ platforms: ['web'] }, both)).toMatchObject({ kind: 'web' });
    expect(resolveCaptureTarget({}, { platforms: { web: { storybook: 'sb' } } })).toMatchObject({
      kind: 'web',
      storybook: 'sb',
    });
  });

  it('needs --platform when the config names two platforms', () => {
    expect(() => resolveCaptureTarget({}, both)).toThrow(
      '`targus capture` captures one platform: pass --platform ios or --platform web',
    );
  });
});

describe('resolveChecks', () => {
  it('is ios without flags or a config, and asks for no app or device', () => {
    expect(resolveChecks({}, null)).toEqual([{ platform: 'ios', target: '' }]);
    expect(resolveChecks({ platforms: ['web'], target: 'wide' }, null)).toEqual([
      { platform: 'web', target: 'wide' },
    ]);
  });

  it('is every platform of the config, with its target, or dark for a dark capture', () => {
    expect(resolveChecks({}, both)).toEqual([
      { platform: 'ios', target: 'dark' },
      { platform: 'web', target: '' },
    ]);
    const named: ProjectConfig = { platforms: { ios: { appearance: 'dark', target: 'night' } } };
    expect(resolveChecks({}, named)).toEqual([{ platform: 'ios', target: 'night' }]);
  });
});
