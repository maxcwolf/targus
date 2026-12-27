import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  loadProjectConfig,
  parsePlatformList,
  selectPlatforms,
  ViewportText,
  type ProjectConfig,
} from './project-config.ts';

const cwd = '/repo';

function reader(files: Record<string, string>) {
  return (file: string): Promise<string> => {
    const text = files[file];
    if (text !== undefined) return Promise.resolve(text);
    return Promise.reject(Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' }));
  };
}

describe('loadProjectConfig', () => {
  it('is null when there is no targus.config.json and none was asked for', async () => {
    await expect(loadProjectConfig({ cwd, read: reader({}) })).resolves.toBeNull();
  });

  it('reads targus.config.json, resolving paths against its directory', async () => {
    const config = await loadProjectConfig({
      cwd,
      read: reader({
        '/repo/targus.config.json': JSON.stringify({
          $schema: 'https://example.com/schema.json',
          onlyChanged: 'always',
          platforms: {
            ios: { app: 'build/App.app', deviceName: 'iPhone 16', appearance: 'dark' },
            web: { storybook: 'storybook-static', viewport: '1280x720', pixelRatio: 2 },
          },
        }),
      }),
    });
    expect(config?.onlyChanged).toBe('always');
    expect(config?.platforms).toEqual({
      ios: {
        app: path.resolve('/repo/build/App.app'),
        deviceName: 'iPhone 16',
        appearance: 'dark',
      },
      web: {
        storybook: path.resolve('/repo/storybook-static'),
        viewport: { width: 1280, height: 720 },
        pixelRatio: 2,
      },
    });
  });
});

describe('loadProjectConfig paths', () => {
  it('keeps a Storybook URL and settings without paths as they are', async () => {
    const config = await loadProjectConfig({
      cwd,
      file: 'ci/targus.json',
      read: reader({
        '/repo/ci/targus.json': JSON.stringify({
          platforms: { ios: { udid: 'SIM' }, web: { storybook: 'https://sb.example.com' } },
        }),
      }),
    });
    expect(config?.platforms).toEqual({
      ios: { udid: 'SIM' },
      web: { storybook: 'https://sb.example.com' },
    });
    const noStorybook = await loadProjectConfig({
      cwd,
      read: reader({ '/repo/targus.config.json': '{"platforms":{"web":{"pixelRatio":1}}}' }),
    });
    expect(noStorybook?.platforms).toEqual({ web: { pixelRatio: 1 } });
  });
});

describe('loadProjectConfig and publish.storybook', () => {
  const load = (storybook: string) =>
    loadProjectConfig({
      cwd,
      file: 'ci/targus.json',
      read: reader({
        '/repo/ci/targus.json': JSON.stringify({ platforms: { ios: {} }, publish: { storybook } }),
      }),
    });

  it('is a directory, relative to the file', async () => {
    expect((await load('../storybook-static'))?.publish).toEqual({
      storybook: path.resolve('/repo/storybook-static'),
    });
  });

  it('needs no platforms beside it, and then a run captures ios as without a config', async () => {
    const config = await loadProjectConfig({
      cwd,
      read: reader({ '/repo/targus.config.json': '{"publish":{"storybook":"sb"}}' }),
    });

    expect(config).toEqual({ publish: { storybook: path.resolve('/repo/sb') } });
    expect(selectPlatforms(undefined, config)).toEqual(['ios']);
  });

  it('is not the URL of a running Storybook', async () => {
    await expect(load('https://sb.example.com')).rejects.toThrow(
      'publish.storybook: expected the directory `storybook build` wrote, not a URL',
    );
  });
});

describe('loadProjectConfig errors', () => {
  it('requires a --config file to exist, and reports other read errors', async () => {
    await expect(loadProjectConfig({ cwd, file: 'nope.json', read: reader({}) })).rejects.toThrow(
      `cannot read the targus config ${path.resolve('/repo/nope.json')}`,
    );
    const denied = () => Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' }));
    await expect(loadProjectConfig({ cwd, read: denied })).rejects.toThrow(/cannot read/);
  });

  it('rejects invalid JSON and invalid settings, naming the file and the field', async () => {
    const file = '/repo/targus.config.json';
    await expect(loadProjectConfig({ cwd, read: reader({ [file]: '{' }) })).rejects.toThrow(
      `${path.resolve(file)} is not valid JSON`,
    );
    for (const [text, issue] of [
      ['{}', 'platforms: name at least one platform'],
      ['{"platforms":{}}', 'platforms: name at least one platform'],
      ['{"platforms":{},"publish":{"storybook":"sb"}}', 'platforms: name at least one platform'],
      ['{"platforms":{"tv":{}}}', 'platforms: Unrecognized key: "tv"'],
      ['{"platforms":{"web":{"viewport":"big"}}}', 'platforms.web.viewport: expected WIDTHxHEIGHT'],
      ['{"onlyChanged":"main","platforms":{"ios":{}}}', 'onlyChanged'],
      ['{"platforms":{"ios":{"appearance":"blue"}}}', 'platforms.ios.appearance'],
      ['{"platforms":{"ios":{"appearances":["blue"]}}}', 'platforms.ios.appearances.0'],
      ['{"platforms":{"ios":{"contentSizes":["ax9"]}}}', 'platforms.ios.contentSizes.0'],
    ] as const) {
      await expect(loadProjectConfig({ cwd, read: reader({ [file]: text }) })).rejects.toThrow(
        issue,
      );
    }
  });

  it('reads from disk by default', async () => {
    await expect(
      loadProjectConfig({ cwd: path.join(import.meta.dirname, 'no-such-dir') }),
    ).resolves.toBeNull();
  });
});

describe('platforms.android', () => {
  const load = (android: object) =>
    loadProjectConfig({
      cwd: '/repo',
      read: (file) =>
        file.endsWith('.json')
          ? Promise.resolve(JSON.stringify({ platforms: { android } }))
          : Promise.reject(Object.assign(new Error('none'), { code: 'ENOENT' })),
    });

  it('takes the settings of a device, with its app relative to the file', async () => {
    const settings = { device: 'Pixel_7', appearances: ['light', 'dark'], contentSizes: ['ax5'] };
    const config = await load({ ...settings, app: 'build/app.apk' });
    expect(config?.platforms?.android).toEqual({ ...settings, app: '/repo/build/app.apk' });
  });

  it('refuses what only iOS has', async () => {
    await expect(load({ udid: 'SIM' })).rejects.toThrow('Unrecognized key: "udid"');
  });
});

describe('ViewportText', () => {
  it('parses WIDTHxHEIGHT', () => {
    expect(ViewportText.parse('1200x900')).toEqual({ width: 1200, height: 900 });
    expect(ViewportText.safeParse('0x900').success).toBe(false);
    expect(ViewportText.safeParse('1200 x 900').success).toBe(false);
  });
});

describe('parsePlatformList', () => {
  it('answers known platforms in run order, without duplicates', () => {
    expect(parsePlatformList('web')).toEqual(['web']);
    expect(parsePlatformList('web, ios,web')).toEqual(['ios', 'web']);
    expect(parsePlatformList('web,android,ios')).toEqual(['ios', 'android', 'web']);
  });

  it('refuses unknown and empty lists', () => {
    expect(() => parsePlatformList('ios,tv')).toThrow(
      '--platform takes ios, android, web or a comma-separated list of them, not tv',
    );
    expect(() => parsePlatformList(' , ')).toThrow(
      '--platform takes ios, android, web or a comma-separated list of them',
    );
  });
});

describe('selectPlatforms', () => {
  const both: ProjectConfig = { platforms: { web: {}, ios: {} } };

  it('prefers the flag, then the config, then ios', () => {
    expect(selectPlatforms(['web'], both)).toEqual(['web']);
    expect(selectPlatforms(undefined, both)).toEqual(['ios', 'web']);
    expect(selectPlatforms(undefined, { platforms: { web: {} } })).toEqual(['web']);
    expect(selectPlatforms(undefined, null)).toEqual(['ios']);
  });
});
