import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { TargusError } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InterruptedError } from '../capture/interrupt.ts';
import { writeCaptureOutput } from '../capture/manifest.ts';
import { loadConfig } from '../config.ts';
import { fixtureCaptureReport } from '../fixtures/fixture-capture.ts';
import type { ProjectConfig } from '../project-config.ts';
import type { CiEnv } from '../run/ci-jobs.ts';
import { fakeBaseline } from '../only-changed/modules.fake.ts';
import { createFakeTargusApi, type FakeTargusApi } from '../run/targus-api.fake.ts';
import type { DeviceOptions } from './capture-device.ts';
import { eachDevice, fakeRunDeps, headSha } from './run.fake.ts';
import { runRun, type RunCommandDeps, type RunCommandOptions } from './run.ts';

// `targus run` for several devices (ADR 0069).

let dir: string;
let api: FakeTargusApi;
let lines: string[];
let captures: DeviceOptions[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-run-devices-'));
  api = createFakeTargusApi();
  lines = [];
  captures = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const devices = [{ name: 'iPhone 16' }, { name: 'iPad mini (A17 Pro)', target: 'ipad' }];
const withDevices = (ios: object = {}): ProjectConfig => ({
  platforms: { ios: { app: 'A.app', devices, ...ios } },
});

/** Write what a capture of the device leaves behind. */
async function writeCapture(options: DeviceOptions): Promise<void> {
  captures.push(options);
  const { simulator, target, out, appearance, bundleId } = options;
  const [name, runtime] =
    'udid' in simulator ? [null, null] : [simulator.type.name, simulator.runtime.name];
  await writeCaptureOutput(out, fixtureCaptureReport(), {
    ...{ platform: 'ios', udid: 'SIM', name, runtime, pixelRatio: 2, appearance, bundleId },
    ...{ appPath: null, settleMs: 0, stabilityGapMs: 0 },
    ...(target === undefined ? {} : { target }),
  });
}

/** Capture every device but the ones that fail with an error. */
const capturing = (failures: Record<string, Error> = {}) =>
  eachDevice(async (options) => {
    const failure = failures[options.target ?? 'phone'];
    if (failure !== undefined) throw failure;
    await writeCapture(options);
  });

/** The options of `targus run` without a flag. */
const tuning: RunCommandOptions = {
  ...{ apiUrl: 'http://localhost:8787', port: 7007, settle: 300, stabilityGap: 150 },
  ...{ attempts: 3, renderTimeout: 10000, connectTimeout: 60000 },
};

let temp = 0;
function run(
  options: Partial<RunCommandOptions> = {},
  deps: Partial<RunCommandDeps> = {},
  { config = withDevices(), ci = {} }: { config?: ProjectConfig | null; ci?: CiEnv } = {},
) {
  return runRun(
    { ...tuning, ...options },
    { ...loadConfig({ TARGUS_TOKEN: 't' }), ci },
    fakeRunDeps(dir, api, (line) => lines.push(line), {
      captureDevices: capturing(),
      loadProjectConfig: () => Promise.resolve(config),
      makeTempDir: () => Promise.resolve(path.join(dir, `tmp-${String((temp += 1))}`)),
      ...deps,
    }),
  );
}

const opened = () =>
  api.callsOf('createBuild').map(({ request }) => {
    const { target, device, runtime, pixelRatio } = request;
    return { target, device, runtime, pixelRatio };
  });

describe('runRun with several devices', () => {
  it('publishes a build for each, named after its type, and ends with a line for each', async () => {
    const { builds, exitCode } = await run({ out: path.join(dir, 'out') });

    expect([builds.length, exitCode]).toEqual([2, 0]);
    const from = { runtime: 'iOS 26.2', pixelRatio: 2 };
    expect(opened()).toEqual([
      { target: '', device: 'iPhone 16', ...from },
      { target: 'ipad', device: 'iPad mini (A17 Pro)', ...from },
    ]);
    expect((await readdir(path.join(dir, 'out'))).sort()).toEqual(['ios', 'ios-ipad']);
    expect(lines).toContain('capturing iPhone 16 (iOS 26.2), then iPad mini (A17 Pro) (iOS 26.2)');
    expect(lines).toContain('== ipad ==');
    const review = '3 changes to review  https://targus.test/builds/build-1';
    expect(lines.slice(-2)).toEqual([
      `iPhone 16            build #1  ${review}`,
      `iPad mini (A17 Pro)  build #1  ${review}`,
    ]);
  });
});

describe('runRun when one device fails', () => {
  it('publishes one when the other fails, fails its check, and says how to run it alone', async () => {
    const ci = { CIRCLE_BRANCH: 'feat', CIRCLE_BUILD_URL: 'https://ci.example.com/jobs/7' };
    const crash = new Error('the app did not connect within 60s\n  check that it launched');

    await expect(run({}, { captureDevices: capturing({ ipad: crash }) }, { ci })).rejects.toBe(
      crash,
    );

    expect(opened().map(({ target }) => target)).toEqual(['']);
    expect(api.callsOf('skipReview').map(({ request }) => request)).toEqual([
      {
        ...{ sha: headSha, platform: 'ios', target: 'ipad', outcome: 'failed' },
        ciUrl: 'https://ci.example.com/jobs/7',
      },
    ]);
    expect(lines).toContain(`[ipad] failed: ${crash.message}`);
    expect(lines.slice(-3)).toEqual([
      'iPad mini (A17 Pro)  failed    the app did not connect within 60s',
      '1 of 2 devices failed',
      'To run it alone, add --device ipad to the same command',
    ]);
  });
});

describe('runRun when devices fail', () => {
  it('fails every device when nothing can be captured, even if no check can say so', async () => {
    const taken = new TargusError('internal', 'port 7007 is already in use');
    api.skipReview = () => Promise.reject(new Error('GitHub is down'));

    const running = run({}, { captureDevices: () => Promise.reject(taken) });

    await expect(running).rejects.toBe(taken);
    expect(lines.slice(-2)).toEqual([
      '2 of 2 devices failed',
      'To run one alone, add --device "iPhone 16" or --device ipad to the same command',
    ]);
  });

  it('keeps a capture that could not be published, and says how to publish it', async () => {
    const { ...before } = api;
    api.submitResults = (id, request) =>
      opened().length === 1
        ? Promise.reject(new TargusError('internal', 'the API is down'))
        : before.submitResults(id, request);

    await expect(run()).rejects.toThrow('the API is down');

    const [kept] = captures;
    const command = `targus run --from-capture "${kept?.out ?? ''}"`;
    expect(lines.some((line) => line.startsWith('[phone]'))).toBe(false);
    expect(lines.find((line) => line.endsWith(command))).toMatch(/^\[iPhone 16\] the capture is/);
    expect(lines.at(-1)).toBe(`To publish what was captured: ${command}`);
    expect(await readdir(kept?.out ?? '')).toContain('manifest.json');
    expect(opened()).toHaveLength(2);
  });

  it('leaves no check and no files of a capture that was stopped', async () => {
    const stopped = new InterruptedError('SIGINT');

    const running = run({}, { captureDevices: capturing({ ipad: stopped }) });

    await expect(running).rejects.toBe(stopped);
    expect(api.callsOf('skipReview')).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
    expect(lines.at(-1)).not.toContain('failed');
  });
});

describe('runRun and the iOS version', () => {
  const runtimes = () =>
    captures.map(({ simulator }) => ('runtime' in simulator ? simulator.runtime.name : null));

  it('is the one of the baseline of each device', async () => {
    api = createFakeTargusApi({ baseline: fakeBaseline() });

    await run();

    expect(runtimes()).toEqual(['iOS 26.0', 'iOS 26.0']);
    expect(api.callsOf('findBaseline').map(({ request }) => request)).toEqual([
      expect.objectContaining({ platform: 'ios', target: '', branch: 'feature/x' }),
      expect.objectContaining({ platform: 'ios', target: 'ipad', prNumber: null }),
    ]);
  });

  it('is the newest, with a warning, when this Mac does not have it', async () => {
    api = createFakeTargusApi({ baseline: fakeBaseline([], { runtime: 'iOS 25.0' }) });

    await run({ device: 'iPhone 17', app: 'A.app' }, {}, { config: null });

    expect(runtimes()).toEqual(['iOS 26.2']);
    expect(lines[1]).toMatch(/^warning: the baseline was captured on iOS 25.0, which this Mac/);
  });

  it('is the one of the config, without asking', async () => {
    await run({}, {}, { config: withDevices({ runtime: 'iOS 26.0' }) });

    expect(runtimes()).toEqual(['iOS 26.0', 'iOS 26.0']);
    expect(api.callsOf('findBaseline')).toEqual([]);
  });

  it('is the newest with a server that does not know the question, but not with one that fails', async () => {
    api = createFakeTargusApi({ baseline: 'old' });
    await run();
    expect(runtimes()).toEqual(['iOS 26.2', 'iOS 26.2']);

    api = createFakeTargusApi({ baseline: new TargusError('internal', 'down') });
    await expect(run()).rejects.toThrow('down');
  });
});

describe('runRun and what it checks first', () => {
  it('refuses an iPhone app on an iPad before anything starts', async () => {
    const readAppPlatforms = () => Promise.resolve({ families: [1], refusedFrom: null });

    await expect(run({}, { readAppPlatforms })).rejects.toThrow(
      'A.app does not support iPad (UIDeviceFamily)',
    );
    expect([captures, api.calls]).toEqual([[], []]);
  });

  it('refuses an iOS version that is not installed before it asks the server', async () => {
    const config = withDevices({ runtime: 'iOS 18.0' });

    await expect(run({}, {}, { config })).rejects.toThrow('Installed: iOS 26.0, iOS 26.2');
    expect(api.calls).toEqual([]);
  });
});

describe('runRun --from-capture of a run of several devices', () => {
  it('publishes each capture under the target it was made for', async () => {
    const out = path.join(dir, 'out');
    await run({ out });
    api = createFakeTargusApi();
    lines = [];

    const { builds } = await run({ fromCapture: out }, {}, { config: null });

    expect(builds).toHaveLength(2);
    expect(opened().map(({ target, device }) => [target, device])).toEqual([
      ['', 'iPhone 16'],
      ['ipad', 'iPad mini (A17 Pro)'],
    ]);
    expect(lines).toContain('== ios-ipad ==');
  });

  it('names the directory to publish again when one cannot be', async () => {
    const out = path.join(dir, 'out');
    await run({ out });
    api = createFakeTargusApi();
    api.createBuild = () => Promise.reject(new Error('the API is down'));

    await expect(run({ fromCapture: out }, {}, { config: null })).rejects.toThrow('is down');

    expect(lines.at(-2)).toBe('2 of 2 captures failed');
    expect(lines.at(-1)).toBe(
      `To publish what was captured: targus run --from-capture "${path.join(out, 'ios')}", ` +
        `targus run --from-capture "${path.join(out, 'ios-ipad')}"`,
    );
  });
});

describe('runRun into the directory of an earlier run', () => {
  const targets = () => opened().map(({ target }) => target);

  it('leaves no capture of the commit before when a device fails', async () => {
    const out = path.join(dir, 'out');
    await run({ out });
    const failing = { captureDevices: capturing({ ipad: new Error('broke') }) };
    await expect(run({ out }, failing)).rejects.toThrow('broke');
    api = createFakeTargusApi();

    await run({ fromCapture: out }, {}, { config: null });

    expect(targets()).toEqual(['']);
  });

  it('leaves no capture of a device that is not in the config any more', async () => {
    const out = path.join(dir, 'out');
    const three = [...devices, { name: 'iPhone 16', target: 'small' }];
    await run({ out }, {}, { config: withDevices({ devices: three }) });
    await run({ out });
    api = createFakeTargusApi();

    await run({ fromCapture: out }, {}, { config: null });

    expect(targets()).toEqual(['', 'ipad']);
  });

  it('takes the place of a capture of one device', async () => {
    const out = path.join(dir, 'out');
    await run({ out, device: 'ipad' });
    await run({ out });
    api = createFakeTargusApi();

    await run({ fromCapture: out, out }, {}, { config: null });

    expect(targets()).toEqual(['', 'ipad']);
  });
});

describe('runRun with a device and the web', () => {
  it('names the platform to run again', async () => {
    const config: ProjectConfig = {
      platforms: { ios: { app: 'A.app', udid: 'SIM' }, web: { storybook: 'sb' } },
    };

    await expect(
      run({}, { captureDevices: capturing({ phone: new Error('broke') }) }, { config }),
    ).rejects.toThrow('broke');

    expect(lines).toContain('ios failed: broke');
    expect(lines).toContain('web failed: no web capture in this test');
    expect(lines.at(-1)).toBe(
      'To run one alone, add --platform ios or --platform web to the same command',
    );
  });
});
