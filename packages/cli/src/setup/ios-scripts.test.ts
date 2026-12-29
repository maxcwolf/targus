import { execFile } from 'node:child_process';
import { chmod, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import { createFakeExec, expoAppFiles, packageJson, writeAppDir } from './app-dir.fake.ts';
import { detectApp } from './detect-app.ts';
import { buildScript, bundleScript } from './ios-scripts.ts';

const run = promisify(execFile);

const noGit = createFakeExec({}).exec;

/** The two scripts of an app. */
async function scriptsOf(files: Readonly<Record<string, string>>, appPath = 'build/Storybook.app') {
  const app = await detectApp(await writeAppDir(files), noGit);
  return { build: buildScript(app, appPath), bundle: bundleScript(app, appPath) };
}

/** Programs that note that they ran, and leave behind what the real ones do. */
const programs = {
  'bin/npx': `echo "npx $*" >> log
case "$*" in
  *prebuild*) rm -rf ios; mkdir -p ios/My.xcworkspace;;
  *export:embed*) echo bundle > build/bundle/main.jsbundle;;
esac`,
  'bin/pod': 'echo "pod $*" >> ../log',
  'bin/node': 'echo index.ts',
  'bin/xcodebuild': `echo xcodebuild >> log
mkdir -p build/derived/Build/Products/Release-iphonesimulator/My.app`,
};

/** Run the build script in a git repository with `files`, and answer what it ran. */
async function build(files: Record<string, string>, tracked: readonly string[] = []) {
  const { build: script, bundle } = await scriptsOf(expoAppFiles);
  const stubs = Object.entries(programs).map(([name, text]) => [name, `#!/bin/bash\n${text}\n`]);
  const root = await writeAppDir({
    'scripts/build-ios-sim.sh': script,
    'scripts/bundle-js.sh': bundle,
    ...(Object.fromEntries(stubs) as Record<string, string>),
    ...files,
  });
  for (const name of Object.keys(programs)) await chmod(path.join(root, name), 0o755);
  await run('git', ['init', '-q', root]);
  if (tracked.length > 0) await run('git', ['-C', root, 'add', '-f', ...tracked]);
  await run('bash', ['-c', 'PATH="$0/bin:$PATH" bash "$0/scripts/build-ios-sim.sh"', root]);
  const log = await readFile(path.join(root, 'log'), 'utf8');
  const app = await readFile(path.join(root, 'build/Storybook.app/main.jsbundle'), 'utf8');
  return { root, log: log.trim().split('\n'), app };
}

const nativeProject = { 'ios/My.xcworkspace/x': '', 'ios/Podfile': 'mine\n' };
const prebuild = 'npx expo prebuild --platform ios';

describe('the build script of an Expo app', () => {
  it('has Expo make the native project when there is none', async () => {
    const { log, app } = await build({});

    expect(log).toEqual([prebuild, 'xcodebuild', expect.stringContaining('export:embed')]);
    expect(app).toBe('bundle\n');
  });

  it('makes one that git ignores again, for what is native in the app now', async () => {
    const { log } = await build({ ...nativeProject, '.gitignore': '/ios\n' });

    expect(log[0]).toBe(prebuild);
  });

  it.each([
    ['is committed', {}, ['ios']],
    ['is committed although git ignores it', { '.gitignore': '/ios\n' }, ['ios']],
    ['is not committed yet, nor ignored', {}, []],
  ])('never replaces a native project that %s', async (_, files, tracked) => {
    const { root, log } = await build({ ...nativeProject, ...files }, tracked);

    expect(log.slice(0, 2)).toEqual(['pod install', 'xcodebuild']);
    expect(await readFile(path.join(root, 'ios/Podfile'), 'utf8')).toBe('mine\n');
  });
});

describe('the scripts', () => {
  it("leave the JavaScript to the one script, not to Xcode's Hermes compiler", async () => {
    expect((await scriptsOf(expoAppFiles)).build).toMatch(
      /export SKIP_BUNDLING=1\n[^]*xcodebuild[^]*\nbash scripts\/bundle-js\.sh\n$/,
    );
  });

  it('set the same variables, and the address of this Mac when Metro sets another', async () => {
    const metro = "module.exports = withStorybook(config, { websockets: 'auto' });";
    const { build: script, bundle } = await scriptsOf({
      ...expoAppFiles,
      'metro.config.js': metro,
    });
    const exported = (text: string): string[] =>
      (text.match(/^export \w+=\S+$/gm) ?? []).filter((line) => !/LANG|SKIP_/.test(line));

    expect(exported(bundle)).toEqual([
      'export EXPO_PUBLIC_STORYBOOK_ENABLED=true',
      'export STORYBOOK_SERVER=false',
      'export STORYBOOK_WS_HOST=localhost',
      'export STORYBOOK_WS_PORT=7007',
    ]);
    expect(exported(script)).toEqual(exported(bundle));
    expect((await scriptsOf(expoAppFiles)).bundle).not.toContain('STORYBOOK_WS_HOST');
  });

  it('write the app where the config has it', async () => {
    const { build: script } = await scriptsOf(expoAppFiles, 'ios/build/My.app');

    expect(script).toContain('mkdir -p build ios/build\n');
    expect(script).toContain('.app" ios/build/My.app\n');
  });

  it('install the pods of a bare app every time, though it can see an Expo somewhere', async () => {
    const { build: script, bundle } = await scriptsOf({
      ...expoAppFiles,
      'package.json': packageJson({ devDependencies: { '@storybook/react-native': '10' } }),
      'node_modules/expo/package.json': '{"version":"57.0.0"}',
    });

    expect(script).toContain('\n(cd ios && pod install)\n');
    expect(script).not.toContain('expo prebuild');
    expect(bundle).toContain('npx react-native bundle');
  });
});
