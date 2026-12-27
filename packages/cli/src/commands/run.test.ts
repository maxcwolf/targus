import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createFakeClock, createFakeIdGenerator, isTargusError } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Exec } from '../adapters/exec.adapter.ts';
import type { GitMetadata } from '../adapters/git.adapter.ts';
import { writeCaptureOutput } from '../capture/manifest.ts';
import { loadConfig, type CliConfig } from '../config.ts';
import { fixtureCaptureReport, writeFixtureCapture } from '../fixtures/fixture-capture.ts';
import { createFakeTargusApi, type FakeTargusApi } from '../run/targus-api.fake.ts';
import { fakeMac } from '../run/this-mac.fake.ts';
import type { CaptureCommandOptions } from './capture.ts';
import { eachDevice } from './run.fake.ts';
import { runRun, type RunCommandDeps, type RunCommandOptions } from './run.ts';

const head = 'a'.repeat(40);
const mergeBase = 'b'.repeat(40);
const ancestor = 'c'.repeat(40);

function fakeGit(overrides: Partial<GitMetadata> = {}): GitMetadata {
  return {
    fetchBase: () => Promise.resolve(),
    headSha: () => Promise.resolve(head),
    currentBranch: () => Promise.resolve('feature/button'),
    folder: () => Promise.resolve(''),
    filesAt: () => Promise.resolve([]),
    isShallow: () => Promise.resolve(false),
    headParents: () => Promise.resolve([]),
    resolveCommit: (ref) => Promise.resolve(ref === 'origin/main' ? mergeBase : null),
    mergeBase: (ref) => Promise.resolve(ref === 'origin/main' ? mergeBase : null),
    firstParentAncestors: () => Promise.resolve([ancestor]),
    ...overrides,
  };
}

let dir: string;
let api: FakeTargusApi;
let lines: string[];
let captures: CaptureCommandOptions[];

function deps(overrides: Partial<RunCommandDeps> = {}): RunCommandDeps {
  const exec: Exec = () => Promise.reject(new Error('no exec in tests'));
  return {
    ...fakeMac,
    exec,
    clock: createFakeClock(),
    ids: createFakeIdGenerator('run'),
    log: (line) => lines.push(line),
    captureDevices: eachDevice(async (options) => {
      captures.push(options);
      await writeFixtureCapture(options.out, 'base', options.appearance);
    }),
    makeTempDir: () => Promise.resolve(path.join(dir, 'tmp-capture')),
    createApi: () => api,
    createGit: () => fakeGit(),
    captureWeb: () => Promise.reject(new Error('no web capture in this test')),
    loadProjectConfig: () => Promise.resolve(null),
    ...overrides,
  };
}

function options(overrides: Partial<RunCommandOptions> = {}): RunCommandOptions {
  return {
    apiUrl: 'http://localhost:8787',
    appearance: 'light',
    port: 7007,
    settle: 300,
    stabilityGap: 150,
    renderTimeout: 10000,
    connectTimeout: 60000,
    attempts: 3,
    ...overrides,
  };
}

const config: CliConfig = { ...loadConfig({}), token: 'tok', ci: {} };

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (isTargusError(error)) return `${error.code}: ${error.message}`;
    throw error;
  }
  return 'resolved';
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-run-test-'));
  api = createFakeTargusApi();
  lines = [];
  captures = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('runRun --from-capture', () => {
  it('publishes a previous capture without touching the simulator', async () => {
    const capture = path.join(dir, 'capture');
    await writeFixtureCapture(capture);

    const output = await runRun(
      options({ fromCapture: capture, deviceName: 'iPhone 16 Pro' }),
      {
        ...config,
        ci: { CIRCLE_BRANCH: 'feature/x', CIRCLE_PULL_REQUEST: 'https://github.com/o/r/pull/5' },
      },
      deps({ findSimulator: () => Promise.reject(new Error('should not be called')) }),
    );

    expect(captures).toEqual([]);
    expect(api.callsOf('createBuild')[0]?.request).toMatchObject({
      sha: head,
      branch: 'feature/x',
      prNumber: 5,
      mergeBaseSha: mergeBase,
      ancestors: [ancestor],
      trigger: 'pr',
      device: 'iPhone 16 Pro',
      appearance: 'light',
      idempotencyKey: 'run-1',
    });
    expect(api.callsOf('uploadImage')).toHaveLength(3);
    expect(output.builds[0]?.counts.new).toBe(3);
    expect(lines).toContain('review: https://targus.test/builds/build-1');
    expect(lines).toContain(`check: targus/ios on ${head.slice(0, 7)}`);
    expect(lines.some((line) => /^ {2}new +3$/.test(line))).toBe(true);
  });
});

describe('runRun --sha', () => {
  it('opens the build on --sha', async () => {
    const capture = path.join(dir, 'capture');
    await writeFixtureCapture(capture);
    const override = 'e'.repeat(40);

    await runRun(
      options({ fromCapture: capture, deviceName: 'X', branch: 'main', sha: override }),
      config,
      deps(),
    );

    expect(api.callsOf('createBuild')[0]?.request.sha).toBe(override);
    expect(lines[0]).toBe('project: example-app (example-org/example-app)');
    expect(lines).toContain('build: build-1');
  });
});

describe('runRun --from-capture against baselines', () => {
  it('diffs against baselines the fake server holds', async () => {
    const capture = path.join(dir, 'capture');
    await writeFixtureCapture(capture);
    const [red, blue] = fixtureCaptureReport().stories;
    if (red?.png == null || blue?.png == null) throw new Error('fixture lost its PNGs');
    api = createFakeTargusApi({
      baselines: { 'fixture-solid--red': red.png, 'fixture-solid--blue': red.png },
      checkRunId: null,
    });

    const output = await runRun(
      options({ fromCapture: capture, deviceName: 'iPhone 16' }),
      config,
      deps(),
    );

    expect(output.builds[0]?.results.map((result) => [result.storyId, result.state])).toEqual([
      ['fixture-solid--red', 'unchanged'],
      ['fixture-solid--blue', 'changed'],
      ['fixture-gradient--default', 'new'],
    ]);
    expect(lines).toContain('check: none (the project has no GitHub App installation)');
  });
});

describe('runRun capturing', () => {
  it('captures into a temp directory and names the device from the simulator', async () => {
    await runRun(options({ udid: 'SIM', app: 'Example.app', limit: 2 }), config, deps());

    expect(captures).toEqual([
      expect.objectContaining({
        simulator: { udid: 'SIM' },
        app: 'Example.app',
        out: path.join(dir, 'tmp-capture'),
        limit: 2,
      }),
    ]);
    expect(api.callsOf('createBuild')[0]?.request.device).toBe('iPhone 16');
  });

  it('pins the --appearance and opens the build with it', async () => {
    await runRun(options({ udid: 'SIM', app: 'A.app', appearance: 'dark' }), config, deps());

    expect(captures[0]?.appearance).toBe('dark');
    expect(api.callsOf('createBuild')[0]?.request.appearance).toBe('dark');
  });

  it('opens a --from-capture build with the appearance its manifest records', async () => {
    const capture = path.join(dir, 'capture');
    await writeFixtureCapture(capture, 'base', 'dark');

    await runRun(options({ fromCapture: capture, deviceName: 'X' }), config, deps());

    expect(api.callsOf('createBuild')[0]?.request.appearance).toBe('dark');
  });

  it('uses --out and bundle and filter flags', async () => {
    const out = path.join(dir, 'out');

    await runRun(
      options({
        udid: 'SIM',
        app: 'A.app',
        out,
        bundleId: 'co.x',
        filter: 'solid',
        deviceName: 'X',
      }),
      config,
      deps(),
    );

    expect(captures[0]).toMatchObject({ out, bundleId: 'co.x', filter: 'solid' });
  });
});

describe('runRun failures', () => {
  it('needs a token, an app or a capture, a device and a branch', async () => {
    expect(await codeOf(runRun(options(), { ...config, token: undefined }, deps()))).toMatch(
      /^unauthorized: TARGUS_TOKEN/,
    );
    expect(await codeOf(runRun(options({ deviceName: 'X' }), config, deps()))).toMatch(
      /^bad_request: pass --device and --app/,
    );
    expect(await codeOf(runRun(options({ fromCapture: dir }), config, deps()))).toMatch(
      /^bad_request: no manifest.json in .*pass a directory `targus capture` wrote/,
    );
    await writeFixtureCapture(dir);
    expect(await codeOf(runRun(options({ fromCapture: dir }), config, deps()))).toMatch(
      /--device-name/,
    );
    const detached = deps({
      createGit: () => fakeGit({ currentBranch: () => Promise.resolve(null) }),
    });
    const fromDir = options({ fromCapture: dir, deviceName: 'X' });
    expect(await codeOf(runRun(fromDir, config, detached))).toMatch(/--branch/);
  });

  it('fails when there is no such simulator, also when --device-name says what to call it', async () => {
    const unknown = deps({ findSimulator: () => Promise.resolve(null) });

    const absent = { udid: 'SIM', app: 'A.app', deviceName: 'iPhone 16' };
    expect(await codeOf(runRun(options(absent), config, unknown))).toMatch(
      /^bad_request: no simulator with UDID SIM: `xcrun simctl list devices available` shows/,
    );
    expect(captures).toEqual([]);
  });

  it('stops on a shallow clone before capturing', async () => {
    const shallow = deps({ createGit: () => fakeGit({ isShallow: () => Promise.resolve(true) }) });

    expect(await codeOf(runRun(options({ udid: 'SIM', app: 'A.app' }), config, shallow))).toMatch(
      /^bad_request: this checkout is a shallow clone.*fetch-depth: 0/,
    );
    expect(captures).toEqual([]);
  });

  it('logs a failed fetch and goes on with the local base branch', async () => {
    const offline = fakeGit({ fetchBase: () => Promise.reject(new Error('no network')) });

    await runRun(
      options({ udid: 'SIM', app: 'A.app', deviceName: 'X' }),
      config,
      deps({ createGit: () => offline }),
    );

    expect(lines[1]).toMatch(/^warning: could not fetch main from origin; using origin\/main/);
  });
});

describe('runRun with an empty capture', () => {
  it('refuses a capture of an empty story index after capturing, before opening a build', async () => {
    const empty = {
      stories: [],
      skipped: [],
      startedAt: '2026-01-01T00:00:00.000Z',
      durationMs: 0,
    };
    const run = {
      platform: 'ios' as const,
      udid: 'SIM',
      appearance: 'light' as const,
      bundleId: 'co.example',
      appPath: null,
      settleMs: 0,
      stabilityGapMs: 0,
    };
    const emptyIndex = deps({
      captureDevices: eachDevice(async (capture) => {
        captures.push(capture);
        await writeCaptureOutput(capture.out, empty, run);
      }),
    });

    expect(
      await codeOf(runRun(options({ udid: 'SIM', app: 'A.app' }), config, emptyIndex)),
    ).toMatch(/^bad_request: the story index is empty/);
    expect(captures).toHaveLength(1);
    expect(api.calls.map(({ method }) => method)).toEqual(['currentProject', 'skipReview']);
    expect(await readdir(dir)).toEqual([]);
    expect(lines.join('\n')).not.toContain('--from-capture');
  });
});
