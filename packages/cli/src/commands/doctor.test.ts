import { describe, expect, it } from 'vitest';

import { expoAppFiles } from '../setup/app-dir.fake.ts';
import { doctor, findings, type Broken } from './doctor.fake.ts';

const packageOf = (files: Readonly<Record<string, string>>): object =>
  JSON.parse(files['package.json'] ?? '{}') as object;

describe('targus doctor', () => {
  it('says that everything is ready, and exits 0', async () => {
    const { exitCode, output } = await doctor();

    expect(output).not.toMatch(/PROBLEM|warning/);
    expect(output).toContain('ok       simulator iPhone 16 (iOS 26.2)');
    expect(output).toContain('Ready: `npx targus run` captures and publishes a build.');
    expect(exitCode).toBe(0);
  });

  it('lists every problem of an app that was never set up, and exits 1', async () => {
    const { exitCode, output } = await doctor({
      files: expoAppFiles,
      without: ['targus.config.json', 'build'],
      env: {},
    });

    expect(output).toContain('PROBLEM  there is no targus config\n           fix: npx targus init');
    expect(output).toContain('.rnstorybook/preview.tsx does not use the withTargus decorator');
    expect(output).toContain("does not show the story alone, over Storybook's websocket channel");
    expect(output).toContain('TARGUS_TOKEN is not set');
    expect(output).toContain('in the settings of your project on the targus server, under Tokens');
    expect(output).toContain('4 problems, listed in the order to fix');
    expect(exitCode).toBe(1);
  });
});

describe('targus doctor in an app that does not have the CLI', () => {
  const bare: Broken = {
    without: ['targus.config.json', 'node_modules/@targus/cli'],
    env: {},
  };

  it.each(['package-lock.json', 'yarn.lock'])(
    'names the published package in every command, with a %s',
    async (lockfile) => {
      const { output } = await doctor({ ...bare, files: { [lockfile]: '' } });

      expect(output).toContain('fix: npx @targus/cli init');
      expect(output).toContain('run `npx @targus/cli doctor` again');
      expect(output).not.toMatch(/(npx|yarn) targus/);
    },
  );

  it('uses the script of an app that runs targus from a checkout', async () => {
    const manifest = { ...packageOf(expoAppFiles), scripts: { targus: 'node ../targus/bin.js' } };
    const { output } = await doctor({
      ...bare,
      files: { 'package.json': JSON.stringify(manifest) },
    });

    expect(output).toContain('fix: npm run targus -- init');
  });
});

const app = 'build/Storybook.app';

const appProblems: [string, Broken, string][] = [
  [
    'a config that cannot be loaded before the dependencies are installed',
    {
      options: {
        loadProjectConfig: () => Promise.reject(new Error("Cannot find package '@targus/cli'")),
      },
    },
    '-> npm install',
  ],
  [
    'a config with a mistake',
    { files: { 'targus.config.json': '{"platforms":{"ios":{"ap":1}}}' } },
    'Unrecognized key: "ap"',
  ],
  [
    'an old Storybook',
    { files: { 'node_modules/@storybook/react-native/package.json': '{"version":"9.1.4"}' } },
    'Storybook 9.1.4 on the device: targus needs 10 or later -> npx storybook@latest upgrade',
  ],
  [
    'dependencies that are not installed',
    { without: ['node_modules'] },
    'the dependencies are not installed -> npm install',
  ],
  [
    'no @targus/react-native',
    { without: ['node_modules/@targus'] },
    '@targus/react-native is not installed -> npx @targus/cli init',
  ],
  [
    'an entry file it does not understand',
    { files: { '.rnstorybook/index.tsx': 'export default 1;' } },
    'cannot tell whether .rnstorybook/index turns on websockets -> pass enableWebsockets',
  ],
  ['no built app', { without: [app] }, `${app} does not exist -> bash scripts/build-ios-sim.sh`],
  [
    'a Debug build',
    { without: [`${app}/main.jsbundle`] },
    `${app} has no JavaScript in it: it is not a Release build -> bash scripts/build-ios-sim.sh`,
  ],
  [
    'an app built without Storybook',
    { files: { [`${app}/main.jsbundle`]: 'the app itself' } },
    `${app} was built without Storybook or without the withTargus decorator -> bash scripts/bundle-js.sh`,
  ],
];

describe('targus doctor and the app', () => {
  it.each(appProblems)('finds %s', async (_, broken, expected) => {
    expect((await findings(broken)).join('\n')).toContain(expected);
  });

  it('warns about an app that is older than its source, without failing', async () => {
    const { exitCode, output } = await doctor({
      files: { 'src/Button.tsx': '' },
      age: `${app}/main.jsbundle`,
      mac: { 'ls-files': 'src/Button.tsx' },
    });

    expect(output).toContain(`warning  ${app} is older than src/Button.tsx`);
    expect(output).toContain('No problem was found, but look at the warning above before');
    expect(output).not.toContain('Ready');
    expect(exitCode).toBe(0);
  });
});

const entry = (options: string): Broken => ({
  files: {
    '.rnstorybook/index.tsx': `view.getStorybookUI({ onDeviceUI: false, shouldPersistSelection: false, ${options} });`,
  },
});
const scripts = (text: string): Record<string, string> => ({ 'scripts/build-ios-sim.sh': text });
const setsSwitch = 'export EXPO_PUBLIC_STORYBOOK_ENABLED=true\n';

const launchProblems: [string, Broken, string][] = [
  [
    'an app that opens on its own screen, with Storybook as a route',
    {
      files: {
        'App.tsx': 'export default Home;',
        'app/storybook.tsx': "export { default } from '../.rnstorybook';",
      },
    },
    'nothing that opens Storybook when the app starts: without that a capture ends in a timeout -> ' +
      'make it do so: https://',
  ],
  [
    'a build script without the variable the app reads',
    { files: scripts('xcodebuild') },
    'scripts/build-ios-sim.sh does not set EXPO_PUBLIC_STORYBOOK_ENABLED, which the app reads -> ' +
      'add to it: export EXPO_PUBLIC_STORYBOOK_ENABLED=true',
  ],
  [
    'a channel that is off in a release build',
    entry('enableWebsockets: __DEV__'),
    "does not show the story alone, over Storybook's websocket channel, during a capture -> npx targus init",
  ],
  [
    'a channel behind a variable that the build script does not set',
    {
      files: {
        ...entry("enableWebsockets: process.env.EXPO_PUBLIC_WS === 'true'").files,
        ...scripts(setsSwitch),
      },
    },
    'does not set EXPO_PUBLIC_WS, which opens the channel to targus -> add to it: export',
  ],
  [
    'a channel behind something it cannot tell',
    entry('enableWebsockets: settings.remote'),
    'opens the channel when `settings.remote` is true, which doctor cannot tell',
  ],
  [
    'a host that is not this Mac',
    entry("enableWebsockets: true, host: '192.168.1.4'"),
    "connects to '192.168.1.4', and targus listens on localhost only -> remove host from",
  ],
  [
    'a port that targus does not listen on by itself',
    entry('enableWebsockets: true, port: 7101'),
    'connects to port 7101, and targus listens on 7007 -> remove port from .rnstorybook/index.tsx, ' +
      'or pass --port 7101 to targus',
  ],
  [
    'an address in metro.config that the scripts do not replace',
    {
      files: {
        'metro.config.js': "module.exports = withStorybook(config, { websockets: 'auto' });",
        ...scripts(setsSwitch),
      },
    },
    'does not set STORYBOOK_WS_HOST, so the app can call the address that metro.config sets',
  ],
  [
    'a build script that writes another app than the config names',
    { without: [app], files: scripts(`${setsSwitch}cp -R x ios/build/My.app`) },
    `the targus config names ${app}, and scripts/build-ios-sim.sh writes ios/build/My.app -> name`,
  ],
  [
    'onlyChanged without what it needs',
    {
      files: {
        'targus.config.json': '{"onlyChanged":true,"platforms":{"ios":{"devices":["iPhone 16"]}}}',
      },
    },
    'metro.config does not use withTargusMetro: every story is captured -> npx targus init',
  ],
];

describe('targus doctor and the start of the app', () => {
  it.each(launchProblems)('finds %s', async (_, broken, expected) => {
    expect((await findings(broken)).join('\n')).toContain(expected);
  });

  it('accepts a channel behind a variable that the scripts set', async () => {
    const broken = entry("enableWebsockets: process.env.EXPO_PUBLIC_WS === 'true'");
    const all = scripts(`${setsSwitch}export EXPO_PUBLIC_WS=true`);

    expect(await findings({ files: { ...broken.files, ...all } })).toEqual([]);
  });
});
