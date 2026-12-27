import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { CommanderError } from 'commander';
import { describe, expect, it } from 'vitest';

import type { CaptureCommandOptions } from './commands/capture.ts';
import type { WebCaptureOptions } from './commands/capture-web.ts';
import type { RunCommandOptions } from './commands/run.ts';
import { loadConfig } from './config.ts';
import { createProgram } from './program.ts';
import type { ProjectConfig } from './project-config.ts';
import { fakeMac } from './run/this-mac.fake.ts';

interface Parsed {
  readonly output: string;
  readonly error: CommanderError | undefined;
  readonly native: CaptureCommandOptions[];
  readonly web: WebCaptureOptions[];
  readonly runs: RunCommandOptions[];
  readonly configs: (string | undefined)[];
}

async function parse(args: string[], project: ProjectConfig | null = null): Promise<Parsed> {
  let output = '';
  const parsed: Omit<Parsed, 'output' | 'error'> = {
    native: [],
    web: [],
    runs: [],
    configs: [],
  };
  const program = createProgram({
    loadConfig: (overrides) => loadConfig({ TARGUS_TOKEN: 't' }, overrides),
    loadProjectConfig: (file) => {
      parsed.configs.push(file);
      return Promise.resolve(project);
    },
    debug: false,
    prepareDeps: { ...fakeMac, exec: () => Promise.reject(new Error('no exec in tests')) },
    runners: {
      capture: (devices) => Promise.resolve(parsed.native.push(...devices)),
      captureWeb: (options) => Promise.resolve(parsed.web.push(options)),
      run: (options) => {
        parsed.runs.push(options);
        return Promise.resolve({ builds: [], exitCode: 0 });
      },
    },
  });
  const sink = { writeOut: (t: string) => (output += t), writeErr: (t: string) => (output += t) };
  for (const command of [program, ...program.commands]) {
    command.exitOverride().configureOutput(sink);
  }
  try {
    await program.parseAsync(args, { from: 'user' });
    return { output, error: undefined, ...parsed };
  } catch (error) {
    if (error instanceof CommanderError) return { output, error, ...parsed };
    throw error;
  }
}

const tuning = { settle: 300, stabilityGap: 150, renderTimeout: 10000, attempts: 3 };

describe('targus capture --platform web', () => {
  it('captures a Storybook with the web defaults', async () => {
    const { web, native, error } = await parse([
      'capture',
      '--platform',
      'web',
      '--storybook',
      'storybook-static',
      '--out',
      'out',
    ]);
    expect(error).toBeUndefined();
    expect(native).toEqual([]);
    expect(web).toEqual([
      {
        ...tuning,
        out: 'out',
        storybook: 'storybook-static',
        viewport: { width: 1200, height: 900 },
        pixelRatio: 1,
      },
    ]);
  });
});

describe('targus capture web flags', () => {
  it('parses --viewport, --pixel-ratio, --filter, --limit, --concurrency and --config', async () => {
    const { web, configs } = await parse(
      [
        'capture',
        '--config',
        'ci/targus.json',
        '--storybook',
        'http://localhost:6006',
        '--viewport',
        '390x844',
        '--pixel-ratio',
        '2',
        '--filter',
        'button',
        '--limit',
        '3',
        '--concurrency',
        '4',
        '--out',
        'out',
      ],
      { platforms: { web: {} } },
    );
    expect(configs).toEqual(['ci/targus.json']);
    expect(web[0]).toMatchObject({
      storybook: 'http://localhost:6006',
      viewport: { width: 390, height: 844 },
      pixelRatio: 2,
      filter: 'button',
      limit: 3,
      concurrency: 4,
    });
  });
});

describe('targus capture of several devices', () => {
  it('forgets what it left in --out for a device that is not in the config any more', async () => {
    const out = await mkdtemp(path.join(tmpdir(), 'targus-capture-several-'));
    for (const name of ['ios-old', 'web']) {
      await mkdir(path.join(out, name));
      await writeFile(path.join(out, name, 'manifest.json'), '{}');
    }
    const devices = [{ name: 'iPhone 16' }, { name: 'iPad mini (A17 Pro)', target: 'ipad' }];

    const { native } = await parse(['capture', '--out', out], {
      platforms: { ios: { app: 'A.app', devices } },
    });

    expect(native.map((options) => path.basename(options.out))).toEqual(['ios', 'ios-ipad']);
    expect(await readdir(path.join(out, 'ios-old'))).toEqual([]);
    expect(await readdir(path.join(out, 'web'))).toEqual(['manifest.json']);
    await rm(out, { recursive: true });
  });
});

describe('targus capture flag errors', () => {
  it('refuses a bad viewport, pixel ratio or platform', async () => {
    for (const [flag, value, message] of [
      ['--viewport', 'wide', 'expected WIDTHxHEIGHT'],
      ['--pixel-ratio', '9', 'expected a number above 0, at most 4'],
      ['--concurrency', '0', 'expected a positive integer'],
      ['--platform', 'tv', 'not tv'],
    ] as const) {
      const { error, output } = await parse(['capture', flag, value, '--out', 'out']);
      expect(error?.exitCode).toBe(1);
      expect(output).toContain(message);
    }
  });
});

describe('targus capture with a config', () => {
  it('takes the iOS app, simulator and appearance from the config', async () => {
    const { native } = await parse(['capture', '--out', 'out', '--bundle-id', 'co.x'], {
      platforms: { ios: { app: '/repo/App.app', udid: 'SIM', appearance: 'dark' } },
    });
    expect(native).toEqual([
      {
        ...tuning,
        out: 'out',
        simulator: { udid: 'SIM' },
        app: '/repo/App.app',
        appearance: 'dark',
        port: 7007,
        connectTimeout: 60000,
        bundleId: 'co.x',
      },
    ]);
  });

  it('needs --platform when the config names both', async () => {
    const { error, output } = await parse(['capture', '--out', 'out'], {
      platforms: { ios: { app: 'A.app', udid: 'SIM' }, web: { storybook: 'sb' } },
    });
    expect(error?.exitCode).toBe(1);
    expect(output).toContain('`targus capture` captures one platform');
  });
});

describe('targus capture --device', () => {
  const capture = ['capture', '--app', 'A.app', '--out', 'out', '--device'];

  it('captures on a simulator of its own, on the newest iOS version', async () => {
    const { native, output } = await parse([...capture, 'iPhone 16', '--simulators', '2']);

    expect(output).toBe('');
    expect(native).toEqual([
      expect.objectContaining({
        simulator: expect.objectContaining({
          type: expect.objectContaining({ name: 'iPhone 16' }) as object,
          runtime: expect.objectContaining({ name: 'iOS 26.2' }) as object,
        }) as object,
        bundleId: 'co.example',
        simulators: 2,
      }),
    ]);
  });

  it('refuses a device that is none, and more simulators than it runs', async () => {
    expect((await parse([...capture, 'iPhone'])).output).toContain('no simulator type is called');
    const many = await parse([...capture, 'iPhone 16', '--simulators', '9']);
    expect(many.output).toContain('expected a number from 1 to 8');
  });
});

describe('targus capture of an Android app', () => {
  const capture = ['capture', '--out', 'out', '--app'];

  it('needs nothing but the APK, whose name says the platform', async () => {
    const { native, output } = await parse([...capture, 'app-release.apk']);

    expect(output).toBe('');
    expect(native).toEqual([
      {
        ...{ ...tuning, out: 'out', port: 7007, connectTimeout: 60000 },
        ...{ platform: 'android', app: 'app-release.apk', appearance: 'light' },
        ...{ simulator: { udid: 'emulator-5554' }, bundleId: 'co.example', notes: ['beta'] },
      },
    ]);
  });

  it('says in --help that it is beta', async () => {
    const { output } = await parse(['capture', '--help']);
    expect(output).toContain('android (beta)');
  });
});

describe('targus run platform flags', () => {
  it('passes --platform as platforms, with the web flags', async () => {
    const { runs } = await parse([
      'run',
      '--platform',
      'web,ios',
      '--storybook',
      'sb',
      '--viewport',
      '800x600',
      '--pixel-ratio',
      '1.5',
      '--concurrency',
      '1',
      '--config',
      'targus.json',
    ]);
    expect(runs[0]).toMatchObject({
      platforms: ['ios', 'web'],
      storybook: 'sb',
      viewport: { width: 800, height: 600 },
      pixelRatio: 1.5,
      concurrency: 1,
      config: 'targus.json',
    });
    expect(runs[0]).not.toHaveProperty('platform');
  });
});
