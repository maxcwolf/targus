import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type SourceModules,
} from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeFakeApp } from '../capture/app-bundle.fake.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { loadConfig } from '../config.ts';
import { packModules, unpackModules } from '../only-changed/module-list.ts';
import { fakeApp, fakeBaseline, fakeIndex, fakeModules } from '../only-changed/modules.fake.ts';
import type { ProjectConfig } from '../project-config.ts';
import { createFakeTargusApi, type FakeTargusApiOptions } from '../run/targus-api.fake.ts';
import { shortHash } from '../storybook/list-vite-modules.ts';
import { cliBuild } from '../version.ts';
import { runCapture, type CaptureCommandDeps, type CaptureCommandOptions } from './capture.ts';
import { eachDevice, fakeRunDeps, runOptions } from './run.fake.ts';
import { runRun, type RunCommandDeps, type RunCommandOptions } from './run.ts';

const build = await cliBuild();
const image = encodeSolidPng(2, 2, [255, 255, 255, 255]);
const cli = { ...loadConfig({}), token: 'tok', ci: {} };

let dir: string;
let app: string;
let lines: string[];
/** What reached the simulator and the channel; empty when neither was started. */
let started: string[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-only-changed-'));
  app = await writeFakeApp(path.join(dir, 'Example.app'));
  await bundle(fakeModules());
  lines = [];
  started = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A bundle that has the list in it as `withTargusMetro` writes it. */
function bundleOf(modules: SourceModules): string {
  const text = Buffer.from(packModules(modules)).toString('base64');
  return `x="targus-modules:1:${shortHash(text)}:${text.length}:${text}"`;
}

const bundle = (modules: SourceModules) =>
  writeFile(path.join(app, 'main.jsbundle'), bundleOf(modules));

/** What `describeSimulator` answers for a simulator of the type `deviceType`. */
const simulator = (deviceType: string | null) => () =>
  Promise.resolve({
    ...{ name: 'CI phone', runtime: 'iOS 26.0', deviceType },
    ...{ pixelRatio: 3, isIpad: false },
  });

/** `targus capture` with a simulator that draws the same for every story. */
function capture(options: CaptureCommandOptions, overrides: Partial<CaptureCommandDeps> = {}) {
  const driver = createFakeDeviceDriver();
  driver.queueScreenshots(...Array.from({ length: 2 * fakeIndex.length }, () => image));
  const channel = createFakeStorybookChannel(fakeIndex);
  channel.setOutcome('text--one', { kind: 'rendered', parameters: { skip: true, delay: null } });
  return runCapture(options, {
    exec: () => Promise.resolve({ stdout: Buffer.from('co.example.app'), stderr: '' }),
    clock: createFakeClock(),
    sleep: () => Promise.resolve(),
    log: (line) => lines.push(line),
    openPort: () =>
      Promise.resolve({
        port: 7007,
        channelOf: () => {
          started.push('channel');
          return channel;
        },
        close: () => Promise.resolve(),
      }),
    createDriver: () => {
      started.push('simulator');
      return driver;
    },
    describeSimulator: simulator('iPhone-17'),
    ...overrides,
  });
}

/** The list a build of this app and simulator uploads, which a baseline then has. */
const uploaded = (skippedStories: string[] = []): SourceModules => ({
  ...fakeModules(
    fakeApp,
    {
      'native:Info.plist': shortHash('<plist/>'),
      'run:targus CLI': build,
      'run:simulator': 'iPhone-17',
      'run:system of the simulator': 'iOS 26.0',
      'run:appearance': 'light',
      'run:list of appearances': 'none',
      'run:list of text sizes': 'none',
      'run:wait before a screenshot': '300ms, then 150ms, 3 attempts',
    },
    skippedStories,
  ),
  files: [
    [
      'main.jsbundle',
      shortHash(JSON.stringify(fakeModules().modules)),
      shortHash(bundleOf(fakeModules())),
      [0],
    ],
  ],
});

async function run(
  options: Partial<RunCommandOptions>,
  server: FakeTargusApiOptions = {},
  overrides: Partial<RunCommandDeps> = {},
) {
  const api = createFakeTargusApi(server);
  const deps = fakeRunDeps(dir, api, (line) => lines.push(line), {
    captureDevices: eachDevice((captureOptions) => capture(captureOptions)),
    ...overrides,
  });
  const result = await runRun(runOptions({ app, ...options }), cli, deps);
  const [submitted] = api.callsOf('submitResults');
  const [created] = api.callsOf('createBuild');
  const [stored] = api.callsOf('putModules');
  return {
    ...{ api, result },
    results: submitted?.request.results.map(({ storyId }) => storyId),
    skipped: submitted?.request.skipped,
    request: created?.request,
    modules: stored === undefined ? null : unpackModules(stored.modules),
  };
}

const cardChanged = fakeModules({ ...fakeApp, 'src/Card.tsx': ['card, edited', 'src/theme.ts'] });
const baseline = {
  baseline: fakeBaseline(),
  modules: packModules(uploaded(['text--one'])),
  baselines: { 'card--one': image, 'card--two': image },
};

describe('targus run', () => {
  it('uploads the module list without being asked to leave stories out', async () => {
    const { api, results, request, modules } = await run({}, baseline);

    expect(results).toEqual(['card--one', 'card--two']);
    expect(modules).toEqual(uploaded(['text--one']));
    expect(api.callsOf('findBaseline')).toEqual([]);
    expect(request).not.toHaveProperty('baselineBuildId');
  });

  it('warns when the list cannot be stored, and publishes the build', async () => {
    const { results } = await run({}, { putModulesError: new Error('no space') });

    expect(results).toHaveLength(2);
    expect(lines).toContain(
      'warning: the module list was not stored, so --only-changed cannot use it: no space',
    );
  });

  it.each([
    ['simctl does not list', () => Promise.resolve(null)],
    ['has no type', simulator(null)],
  ])('captures an app without a list on a simulator that %s', async (_why, describeSimulator) => {
    const { modules, results } = await run({ onlyChanged: true }, baseline, {
      captureDevices: eachDevice((options) => capture(options, { describeSimulator })),
    });

    expect(modules).toBeNull();
    expect(results).toHaveLength(2);
    expect(lines).toContain(
      'only-changed: capturing everything: simctl does not say which simulator this is and which ' +
        'system it has',
    );
  });
});

describe('targus run --only-changed', () => {
  it('captures the stories of the change and names the baseline of the others', async () => {
    await bundle(cardChanged);
    const { api, results, skipped, request, modules } = await run({ onlyChanged: true }, baseline);

    expect(api.callsOf('findBaseline').map((call) => call.request)).toEqual([
      expect.objectContaining({ platform: 'ios', target: '', branch: 'feature/x' }),
    ]);
    expect(results).toEqual(['card--one', 'card--two']);
    expect(skipped).toEqual([{ storyId: 'text--one', reason: 'parameter' }]);
    expect(request).toMatchObject({ baselineBuildId: 'build-41' });
    expect(modules?.skippedStories).toEqual(['text--one']);
  });

  it('starts no simulator when nothing changed, and still publishes a build', async () => {
    const { results, skipped, result } = await run({ onlyChanged: true }, baseline);

    expect(started).toEqual([]);
    expect(results).toEqual([]);
    expect(skipped).toEqual([
      { storyId: 'card--one', reason: 'unaffected' },
      { storyId: 'card--two', reason: 'unaffected' },
      { storyId: 'text--one', reason: 'parameter' },
    ]);
    expect(result.builds).toHaveLength(1);
    expect(lines).toContain('no story to capture, so the simulator is not started');
    expect(lines).toContain('not affected by what changed: 2 stories, which keep their images');
    expect(lines.join('\n')).not.toMatch(/warning|--filter/);
  });

  it('can be split: the capture carries the choice to --from-capture', async () => {
    const out = path.join(dir, 'out');
    await run({ onlyChanged: true, out }, baseline);
    const { skipped, request, modules } = await run({ fromCapture: out }, baseline);

    expect(skipped).toHaveLength(3);
    expect(request).toMatchObject({ baselineBuildId: 'build-41' });
    expect(modules).toEqual(uploaded(['text--one']));
  });

  it('keeps the reason of the stories --filter leaves out', async () => {
    await bundle(cardChanged);
    const { results, skipped } = await run({ onlyChanged: true, filter: 'card--one' }, baseline);

    expect(results).toEqual(['card--one']);
    expect(skipped).toEqual([
      { storyId: 'card--two', reason: 'filter' },
      { storyId: 'text--one', reason: 'filter' },
    ]);
  });
});

describe('when targus run --only-changed applies', () => {
  it('captures everything on another type of simulator with the same name', async () => {
    const { results } = await run({ onlyChanged: true }, baseline, {
      captureDevices: eachDevice((options) =>
        capture(options, { describeSimulator: simulator('iPhone-SE-3rd-generation') }),
      ),
    });

    expect(results).toHaveLength(2);
    expect(lines).toContain(
      'only-changed: capturing everything: the simulator changed: iPhone-17 > ' +
        'iPhone-SE-3rd-generation',
    );
  });

  it('captures everything on the default branch, unless it is always', async () => {
    const main = await run({ onlyChanged: true, branch: 'main' }, baseline);
    const always = await run({ onlyChanged: 'always', branch: 'main' }, baseline);

    expect(main.results).toHaveLength(2);
    expect(always.results).toEqual([]);
  });

  it('is on when the project config says so, and says in --json what it compared', async () => {
    await bundle(cardChanged);
    const json = path.join(dir, 'run.json');
    await run({ json }, baseline, {
      loadProjectConfig: () => Promise.resolve({ onlyChanged: true, platforms: { ios: {} } }),
    });

    expect(JSON.parse(await readFile(json, 'utf8'))).toMatchObject({
      builds: [
        {
          onlyChanged: {
            capturedEverything: null,
            comparedWith: { number: 41 },
            changedModules: [{ path: 'src/Card.tsx', storyFiles: ['src/Card.stories.tsx'] }],
          },
        },
      ],
    });
  });

  it('is refused with a capture made earlier, before anything else', async () => {
    const refused = run({ onlyChanged: true, fromCapture: dir });
    await expect(refused).rejects.toThrow('--from-capture is already captured');
  });
});

describe('targus run --only-changed and the project config', () => {
  it.each<[string, NonNullable<ProjectConfig['platforms']>['ios']]>([
    ['appearances changed: none > dark', { appearances: ['dark'] }],
    ['text sizes changed: none > ax5', { contentSizes: ['ax5'] }],
  ])('captures everything when the list of %s', async (what, ios) => {
    const { results } = await run({ onlyChanged: true }, baseline, {
      loadProjectConfig: () => Promise.resolve({ platforms: { ios } }),
    });

    expect(new Set(results)).toEqual(new Set(['card--one', 'card--two']));
    expect(lines).toContain(`only-changed: capturing everything: the list of ${what}`);
  });
});
