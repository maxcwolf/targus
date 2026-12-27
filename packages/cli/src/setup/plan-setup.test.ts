import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadProjectConfig } from '../project-config.ts';
import { createFakeExec, expoAppFiles, packageJson, without, writeAppDir } from './app-dir.fake.ts';
import { detectApp } from './detect-app.ts';
import type { SetupPlan } from './plan-builder.ts';
import { planSetup } from './plan-setup.ts';
import { unpublishedVersion } from './required-packages.ts';
import { writeChanges } from './write-changes.ts';

const version = '1.2.3';

async function planFor(
  files: Readonly<Record<string, string>>,
  answers: Record<string, string> = {},
): Promise<{ root: string; plan: SetupPlan }> {
  const root = await writeAppDir(files);
  const { exec } = createFakeExec(answers);
  return { root, plan: await planSetup(await detectApp(root, exec), exec, version) };
}

const paths = ({ changes }: SetupPlan): string[] => changes.map((change) => change.path);

const written = ({ changes }: SetupPlan, name: string): string =>
  changes.find((change) => change.path === name)?.after ?? '';

describe('planSetup for an Expo app', () => {
  it('plans every file a first build needs, and none after they are written', async () => {
    const { root, plan } = await planFor(expoAppFiles);

    expect(plan).toMatchObject({ install: [], kept: [], byHand: [] });
    expect(paths(plan)).toEqual([
      'targus.config.ts',
      '.rnstorybook/preview.tsx',
      '.rnstorybook/index.tsx',
      'metro.config.js',
      'scripts/build-ios-sim.sh',
      'scripts/bundle-js.sh',
      '.github/workflows/targus.yml',
      '.gitignore',
    ]);

    await writeChanges(root, plan.changes);
    const { exec } = createFakeExec({ 'check-ignore': '' });
    const again = await planSetup(await detectApp(root, exec), exec, version);
    expect(again.changes).toEqual([]);
    expect(again.kept).toHaveLength(7);
  });

  it('writes a config that names the app and a simulator type', async () => {
    const { plan } = await planFor(expoAppFiles);

    expect(written(plan, 'targus.config.ts')).toBe(`import { defineConfig } from '@targus/cli';

export default defineConfig({
  platforms: {
    ios: {
      app: 'build/Storybook.app',
      devices: ['iPhone 16'],
    },
  },
});
`);
  });

  it('sets the same switches in both scripts, and the entry file in neither', async () => {
    const { plan } = await planFor(expoAppFiles);

    for (const script of ['scripts/build-ios-sim.sh', 'scripts/bundle-js.sh']) {
      expect(written(plan, script)).toContain('export EXPO_PUBLIC_STORYBOOK_ENABLED=true\n');
    }
    expect(written(plan, 'scripts/bundle-js.sh')).toContain('resolveAppEntry');
  });
});

describe('the build script', () => {
  it("leaves the JavaScript to the other script, not to Xcode's Hermes compiler", async () => {
    const { plan } = await planFor(expoAppFiles);
    const script = written(plan, 'scripts/build-ios-sim.sh');

    expect(script).toMatch(
      /export SKIP_BUNDLING=1\n[^]*xcodebuild[^]*\nbash scripts\/bundle-js\.sh\n$/,
    );
  });
});

describe('planSetup for other apps', () => {
  it('builds a bare app with CocoaPods and the React Native CLI', async () => {
    const { plan } = await planFor({
      ...expoAppFiles,
      'package.json': packageJson({ devDependencies: { '@storybook/react-native': '10' } }),
    });

    expect(written(plan, 'scripts/build-ios-sim.sh')).toContain('(cd ios && pod install)');
    expect(written(plan, 'scripts/bundle-js.sh')).toContain(
      'npx react-native bundle --platform ios --dev false --entry-file index.js',
    );
    expect(written(plan, '.github/workflows/targus.yml')).toContain("hashFiles('ios/**'");
  });

  it('sets up a web Storybook alone, with the browser it needs', async () => {
    const { plan } = await planFor({
      'package.json': packageJson({ devDependencies: { storybook: '10' } }),
      '.storybook/main.ts': '',
      'node_modules/@targus/cli/package.json': packageJson({ version }),
    });

    expect(plan.install).toEqual(['playwright-core']);
    expect(paths(plan)).toEqual(['targus.config.ts', '.github/workflows/targus.yml', '.gitignore']);
    const workflow = written(plan, '.github/workflows/targus.yml');
    expect(workflow).toContain('npx storybook build');
    expect(workflow).not.toContain('macos');
  });

  it('leaves the CI of another service to the user', async () => {
    const { plan } = await planFor({ ...expoAppFiles, '.circleci/config.yml': 'jobs: {}' });

    expect(plan.byHand).toEqual([expect.stringContaining('ci-circleci.md')]);
    expect(paths(plan)).not.toContain('.github/workflows/targus.yml');
  });
});

describe('planSetup and what is there already', () => {
  it('keeps every file of an app that was set up by hand, and its app', async () => {
    const { plan } = await planFor({
      ...expoAppFiles,
      'scripts/build-ios-sim.sh': 'cp -R x.app build/MyApp.app\n',
      '.github/workflows/targus.yml': 'name: mine\n',
    });

    expect(plan.kept).toEqual(['scripts/build-ios-sim.sh', '.github/workflows/targus.yml']);
    expect(written(plan, 'targus.config.ts')).toContain("app: 'build/MyApp.app'");
    expect(written(plan, 'scripts/bundle-js.sh')).toContain('app=build/MyApp.app\n');
  });

  it('warns that a config for two platforms changes what a job without --platform does', async () => {
    const { plan } = await planFor({
      ...expoAppFiles,
      '.storybook/main.ts': '',
      '.github/workflows/targus.yml': 'run: targus run --udid x',
    });

    expect(plan.byHand).toEqual([expect.stringContaining('pass --platform ios or --platform web')]);
  });

  it('says what to do in a file it does not understand, or that is not there', async () => {
    const { plan } = await planFor({
      ...expoAppFiles,
      '.rnstorybook/preview.tsx': 'export default makePreview();\n',
      '.rnstorybook/index.tsx': 'export default 1;\n',
    });

    expect(plan.byHand).toEqual([
      expect.stringContaining('.rnstorybook/preview.tsx: add withTargus last'),
      expect.stringContaining('.rnstorybook/index.tsx: give getStorybookUI these options'),
    ]);
  });

  it('adds to .gitignore only what git does not ignore', async () => {
    const files = { ...expoAppFiles, '.gitignore': 'build\n' };
    const { plan } = await planFor(files, { 'check-ignore -q build/x': '' });

    expect(written(plan, '.gitignore')).toBe('build\n\n# targus builds and captures\n/visual/\n');
  });

  it('writes JSON for a CLI that is run from a checkout, which a module could not import', async () => {
    const { root, plan } = await planFor({
      ...expoAppFiles,
      'package.json': packageJson({
        scripts: { targus: 'node ../targus/packages/cli/dist/bin.js' },
        devDependencies: { '@storybook/react-native': '10' },
      }),
    });
    await writeChanges(root, plan.changes);

    expect(await loadProjectConfig({ cwd: root })).toMatchObject({
      platforms: { ios: { app: path.join(root, 'build/Storybook.app') } },
    });
  });
});

describe('planSetup packages', () => {
  const withoutPackage = without(expoAppFiles, 'node_modules/@targus/react-native/package.json');

  it('adds the packages of its own version', async () => {
    const { plan } = await planFor(withoutPackage);

    expect(plan.install).toEqual(['@targus/react-native@1.2.3']);
  });

  it('does not ask npm for a version that was never published', async () => {
    const root = await writeAppDir(withoutPackage);
    const { exec } = createFakeExec({});

    await expect(planSetup(await detectApp(root, exec), exec, unpublishedVersion)).rejects.toThrow(
      'does not have @targus/react-native, which are not on npm yet',
    );
  });

  it('refuses a Storybook that is too old', async () => {
    await expect(
      planFor({
        ...expoAppFiles,
        'node_modules/@storybook/react-native/package.json': packageJson({ version: '9.1.4' }),
      }),
    ).rejects.toThrow('targus needs @storybook/react-native 10 or later, and this app has 9.1.4');
  });
});

describe('planSetup and what the built app opens on', () => {
  it('leaves an app that nothing opens Storybook in to the user, with what to write', async () => {
    const { plan } = await planFor({ ...expoAppFiles, 'App.tsx': 'export default Home;\n' });

    expect(plan.byHand).toEqual([
      expect.stringContaining("registerRootComponent(require('./.rnstorybook')"),
    ]);
    // The variable the advice names, so that the scripts suit the app once it is followed.
    expect(written(plan, 'scripts/bundle-js.sh')).toContain(
      'export EXPO_PUBLIC_STORYBOOK_ENABLED=true',
    );
  });

  it('advises a bare app to have Storybook take the place of its entry', async () => {
    const { plan } = await planFor({
      ...expoAppFiles,
      'package.json': packageJson({ devDependencies: { '@storybook/react-native': '10' } }),
      'App.tsx': 'export default Home;\n',
    });

    expect(plan.byHand).toEqual([expect.stringContaining('@storybook/react-native/withStorybook')]);
    expect(written(plan, 'scripts/bundle-js.sh')).toContain('export STORYBOOK_ENABLED=true');
  });

  it('names a port and a host that targus cannot answer on', async () => {
    const { plan } = await planFor({
      ...expoAppFiles,
      '.rnstorybook/index.tsx': "view.getStorybookUI({ port: 7101, host: '10.0.0.2' });\n",
    });

    expect(plan.byHand).toEqual([
      ".rnstorybook/index.tsx: remove host: '10.0.0.2', since targus listens on localhost only",
      '.rnstorybook/index.tsx: remove port: 7101, or pass --port 7101 to targus, in the CI job too',
    ]);
  });
});

describe('planSetup and the built app of a config or a script', () => {
  const config = (app: string): Record<string, string> => ({
    'targus.config.ts': `export default { platforms: { ios: { app: ${app} } } };`,
  });

  it('writes scripts for the app that the config names', async () => {
    const { plan } = await planFor({ ...expoAppFiles, ...config("'ios/build/My.app'") });

    expect(plan.byHand).toEqual([]);
    expect(written(plan, 'scripts/build-ios-sim.sh')).toContain('.app" ios/build/My.app\n');
    expect(written(plan, 'scripts/bundle-js.sh')).toContain('app=ios/build/My.app\n');
    expect(written(plan, '.github/workflows/targus.yml')).toContain('path: ios/build/My.app\n');
  });

  it.each([
    [
      'a config it cannot read',
      config('built()'),
      'targus.config.ts: make sure that the built app',
    ],
    [
      'a build script it cannot read',
      { 'scripts/build-ios-sim.sh': 'cp -R "$app" "build/$name.app"' },
      'scripts/build-ios-sim.sh: make sure that the built app it names is build/Storybook.app',
    ],
    [
      'a config and a script that disagree',
      { ...config("'build/A.app'"), 'scripts/build-ios-sim.sh': 'cp -R x build/B.app' },
      'scripts/build-ios-sim.sh: it writes build/B.app, and the targus config names build/A.app',
    ],
    [
      'a bundle script of its own, which the new build script runs',
      { 'scripts/bundle-js.sh': 'echo mine' },
      'scripts/bundle-js.sh: scripts/build-ios-sim.sh runs it',
    ],
  ])('tells the user about %s', async (_, files, expected) => {
    const { plan } = await planFor({ ...expoAppFiles, ...files });

    expect(plan.byHand).toEqual([expect.stringContaining(expected)]);
  });
});

describe('planSetup for `--only-changed`', () => {
  const web = (main: string): Record<string, string> => ({
    ...expoAppFiles,
    'node_modules/playwright-core/package.json': '{}',
    '.storybook/main.ts': main,
  });

  it('adds the addon to a web Storybook that Vite builds, and to no other', async () => {
    const vite = await planFor(
      web("export default { framework: 'react-native-web-vite', addons: [] };"),
    );
    const webpack = await planFor(
      web("export default { framework: 'react-webpack5', addons: [] };"),
    );

    expect(written(vite.plan, '.storybook/main.ts')).toContain("addons: ['@targus/cli']");
    expect(paths(webpack.plan)).not.toContain('.storybook/main.ts');
  });

  it('says how when it does not understand the config of the bundler', async () => {
    const files = { ...web('vite; addons;'), 'metro.config.js': 'export default config;\n' };
    const { plan } = await planFor(files);

    expect(plan.byHand).toEqual([
      expect.stringMatching(/^metro\.config\.js: only for `targus run --only-changed`/),
      expect.stringMatching(/^\.storybook\/main\.ts: only for `targus run --only-changed`/),
    ]);
  });
});

describe('planSetup for an app whose config names Android', () => {
  const config = (platforms: object) => ({
    ...expoAppFiles,
    'targus.config.json': packageJson({ platforms }),
  });
  const android = { app: 'build/app-release.apk' };

  it('leaves out everything that is for iOS when the config leaves that out', async () => {
    const { plan } = await planFor(config({ android }));

    expect(paths(plan)).toEqual([
      '.rnstorybook/preview.tsx',
      '.rnstorybook/index.tsx',
      'metro.config.js',
      '.gitignore',
    ]);
    expect(plan.byHand).toEqual([
      expect.stringMatching(/^Android \(beta\): .*docs\/guide\/android\.md/),
    ]);
    expect(plan.isForIos).toBe(false);
  });

  it('sets iOS up as usual when the config names both', async () => {
    const ios = { app: 'build/Storybook.app', devices: ['iPhone 16'] };
    const { plan } = await planFor(config({ ios, android }));

    expect(paths(plan)).toContain('scripts/build-ios-sim.sh');
    expect(paths(plan)).toContain('.github/workflows/targus.yml');
    expect(plan.byHand).toEqual([expect.stringMatching(/^Android \(beta\): /)]);
  });

  it('writes a workflow for the web part alone', async () => {
    const { plan } = await planFor({
      ...config({ android, web: { storybook: 'storybook-static' } }),
      '.storybook/main.ts': '',
    });

    const workflow = written(plan, '.github/workflows/targus.yml');
    expect(workflow).toContain('--platform web');
    expect(workflow).not.toContain('--platform ios');
  });
});
