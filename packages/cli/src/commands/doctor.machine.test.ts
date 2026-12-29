import { TargusError } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { ChannelServer } from '../adapters/channel-server.ts';
import { ExecError } from '../adapters/exec.adapter.ts';
import { fakeRuntime, fakeSimulators } from '../run/this-mac.fake.ts';
import { packageJson } from '../setup/app-dir.fake.ts';
import { doctor, findings, type Broken } from './doctor.fake.ts';

/** How git answers that a ref does not exist. */
const noSuchRef = new ExecError('x', '', { cause: Object.assign(new Error('x'), { code: 1 }) });

/** A Mac whose `simctl list` differs from the usual one in `changes`. */
const simulators = (changes: Partial<typeof fakeSimulators>): string =>
  JSON.stringify({ ...fakeSimulators, ...changes });

const withIos = (settings: object): Record<string, string> => ({
  'targus.config.json': JSON.stringify({
    platforms: { ios: { app: 'build/Storybook.app', ...settings } },
  }),
});

/** What `plutil` says of an app that iOS 27 stops at launch. */
const refusedBy27 = { '-convert xml1': '<key>DTPlatformVersion</key><string>27.2</string>' };
const ios27 = fakeRuntime('27.2', 'iPhone 16', 'iPhone 17');
const both = simulators({ runtimes: [...fakeSimulators.runtimes, ios27] });

const macProblems: [string, Broken, string][] = [
  [
    'no Xcode',
    { mac: { 'xcodebuild -version': new ExecError('x', 'requires Xcode') } },
    'Xcode is not installed, or not the one in use -> install Xcode from the App Store',
  ],
  [
    'a license nobody accepted',
    { mac: { 'xcodebuild -version': new ExecError('agree to the license', 'license') } },
    'the Xcode license is not accepted -> sudo xcodebuild -license accept',
  ],
  [
    'no iOS',
    { mac: { 'simctl list': simulators({ runtimes: [] }) } },
    'no iOS simulator is installed -> xcodebuild -downloadPlatform iOS',
  ],
  [
    'a type that does not exist',
    { files: { 'targus.config.json': '{"platforms":{"ios":{"devices":["iPhone 99"]}}}' } },
    'no simulator type is called "iPhone 99" -> use "iPhone 16" or "iPhone 17"',
  ],
  [
    'an app that no installed iOS launches',
    { mac: { ...refusedBy27, 'simctl list': simulators({ runtimes: [ios27] }) } },
    'this Mac has no older iOS for iPhone 16 -> install one with `xcodebuild -downloadPlatform',
  ],
  [
    'an iOS version in the config that does not launch the app',
    {
      files: withIos({ devices: ['iPhone 16'], runtime: 'iOS 27.2' }),
      mac: { ...refusedBy27, 'simctl list': both },
    },
    'iPhone 16 (iOS 27.2) does not launch this app, which has no UIApplicationSceneManifest -> ' +
      "set runtime: 'iOS 26.2' in platforms.ios, or leave it out",
  ],
  [
    'a simulator of the user that does not launch the app',
    {
      files: withIos({ udid: 'MINE' }),
      mac: {
        ...refusedBy27,
        'simctl list': simulators({
          runtimes: [ios27],
          devices: {
            [ios27.identifier]: [
              {
                name: 'my phone',
                udid: 'MINE',
                isAvailable: true,
                state: '',
                deviceTypeIdentifier: '',
              },
            ],
          },
        }),
      },
    },
    'my phone (iOS 27.2) does not launch this app',
  ],
  [
    'the second of two devices, which the app does not support',
    {
      files: withIos({ devices: ['iPhone 16', { name: 'iPad mini (A17 Pro)', target: 'ipad' }] }),
      mac: { 'UIDeviceFamily json': '[1]' },
    },
    'Storybook.app does not support iPad',
  ],
  [
    'the simulator of another Mac',
    { files: { 'targus.config.json': '{"platforms":{"ios":{"udid":"THEIRS"}}}' } },
    "this Mac has no simulator THEIRS, which the targus config names -> name a type instead of a udid in platforms.ios: devices: ['iPhone 16']",
  ],
  [
    'no simulator in the config',
    { files: { 'targus.config.json': '{"platforms":{"ios":{}}}' } },
    "the targus config names no simulator -> add devices: ['iPhone 16'] to platforms.ios",
  ],
  [
    'another computer than a Mac',
    { deps: { platform: 'linux' } },
    'an iOS capture needs a Mac with Xcode -> run it on a Mac',
  ],
];

describe('targus doctor and the Mac', () => {
  it.each(macProblems)('finds %s', async (_, broken, expected) => {
    expect((await findings(broken)).join('\n')).toContain(expected);
  });

  it('names the program that holds the port', async () => {
    const other = await ChannelServer.listen(0);
    try {
      const listed = await findings({
        mac: { lsof: 'p4321\ncnode\n' },
        deps: { port: other.port },
      });
      expect(listed).toEqual([
        `port ${other.port}, where the app connects to targus, is in use by node (pid 4321) -> ` +
          'stop it: often a Metro server or another targus run in a terminal',
      ]);
    } finally {
      await other.close();
    }
  });
});

const web: Broken = {
  files: {
    'package.json': packageJson({
      devDependencies: { storybook: '10' },
      scripts: { 'build:sb': 'storybook build' },
    }),
    '.storybook/main.ts': '',
    'targus.config.json': '{"platforms":{"web":{"storybook":"storybook-static"}}}',
  },
};
const launchFails = (message: string): Broken => ({
  ...web,
  deps: { launchBrowser: () => Promise.reject(new TargusError('bad_request', message)) },
});

describe('targus doctor and the web', () => {
  it('checks the web alone when only that is captured', async () => {
    const { output } = await doctor({
      files: { ...web.files, 'storybook-static/index.json': '{}' },
    });

    expect(output).toContain('chromium 141');
    expect(output).not.toMatch(/iOS|PROBLEM/);
  });

  it('warns about a Storybook that is older than its source', async () => {
    const listed = await findings({
      files: { ...web.files, 'storybook-static/index.json': '{}', 'src/New.stories.tsx': '' },
      mac: { 'ls-files': 'src/New.stories.tsx' },
      age: 'storybook-static/index.json',
    });

    expect(listed).toEqual([
      'the web Storybook in storybook-static is older than src/New.stories.tsx -> npm run build:sb',
    ]);
  });

  it.each<[string, Broken, string]>([
    ['a Storybook that is not built', web, '-> npm run build:sb'],
    [
      'onlyChanged without what it needs',
      {
        files: {
          ...web.files,
          'targus.config.json': '{"onlyChanged":true,"platforms":{"web":{}}}',
        },
      },
      '.storybook/main.ts does not have the @targus/cli addon: every story is captured -> npx targus init',
    ],
    [
      'no playwright-core',
      launchFails('web capture needs the playwright-core package: add it'),
      'playwright-core is not installed -> npm install -D -E playwright-core',
    ],
    [
      'no browser',
      launchFails('cannot start Chromium (no executable): run in the image'),
      'cannot start Chromium (no executable) -> npx playwright-core install chromium',
    ],
  ])('finds %s', async (_, broken, expected) => {
    expect((await findings(broken)).join('\n')).toContain(expected);
  });
});

const rejects = (code: 'unauthorized' | 'internal', message: string): Broken => ({
  currentProject: () => Promise.reject(new TargusError(code, message)),
});

const refused = new TargusError(
  'internal',
  'GET /api/projects/current: cannot reach http://127.0.0.1:9399',
  {
    cause: Object.assign(new Error('x'), {
      code: 'ECONNREFUSED',
      address: '127.0.0.1',
      port: 9399,
    }),
  },
);

const publishingProblems: [string, Broken, string][] = [
  [
    'an empty token',
    { env: { TARGUS_TOKEN: '' } },
    'TARGUS_TOKEN is empty -> export the project token',
  ],
  [
    'a token the server does not know',
    rejects('unauthorized', 'no'),
    'the targus API at https://targus.example rejected TARGUS_TOKEN -> export a token of ' +
      'this project; make a new one in its settings, under Tokens',
  ],
  [
    'a server that does not answer',
    rejects('internal', 'GET /api/projects/current failed'),
    'GET /api/projects/current failed -> check TARGUS_API_URL',
  ],
  [
    'a wrong address, with the cause beside the problem',
    { currentProject: () => Promise.reject(refused) },
    'cannot reach http://127.0.0.1:9399: connection refused: 127.0.0.1:9399 -> check the API URL',
  ],
  [
    'a server that does not match, with what to do as the fix',
    rejects(
      'internal',
      'this CLI and the targus server do not match: upgrade the older one\n' +
        'GET /api/projects/current returned an unexpected body:\n✖ Invalid input\n  → at project',
    ),
    'this CLI and the targus server do not match -> upgrade the older one',
  ],
  [
    'a shallow clone',
    { mac: { '--is-shallow-repository': 'true' } },
    'every story would be reported as new -> git fetch --unshallow',
  ],
  [
    'a folder without a commit',
    { mac: { 'rev-parse HEAD': new ExecError('x', 'x') } },
    'there is no git commit here',
  ],
  [
    'the token of another project',
    { mac: { 'remote get-url': 'https://github.com/my-org/other' } },
    'the token is for my-org/my-app, and this checkout is my-org/other',
  ],
  [
    'a default branch that does not exist',
    {
      mac: { '--verify': noSuchRef, 'ls-remote': '' },
    },
    "the project's default branch is main, which this repository does not have -> choose",
  ],
  [
    'a workflow for another branch than the baselines are on',
    { files: { '.github/workflows/targus.yml': 'on:\n  push:\n    branches: ["master"]\n' } },
    "runs on pushes to master, and the project's default branch is main: no build would become the " +
      'baseline -> write branches: ["main"] there',
  ],
];

describe('targus doctor and publishing', () => {
  it.each(publishingProblems)('finds %s', async (_, broken, expected) => {
    expect((await findings(broken)).join('\n')).toContain(expected);
  });
});

describe('targus doctor and a workflow that will run', () => {
  it.each(['branches: [main]', "branches: ['release/*', main]", 'branches: ["*"]', 'tags: [v1]'])(
    'has nothing against %s',
    async (on) => {
      const files = { '.github/workflows/targus.yml': `on:\n  push:\n    ${on}\n` };

      expect(await findings({ files })).toEqual([]);
    },
  );
});
