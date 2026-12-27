import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  addFiles,
  createFakeExec,
  expoAppFiles,
  packageJson,
  without,
  writeAppDir,
} from './app-dir.fake.ts';
import { detectApp } from './detect-app.ts';

const noGit = createFakeExec({}).exec;

describe('detectApp', () => {
  it('finds an Expo app with Storybook on the device', async () => {
    const root = await writeAppDir(expoAppFiles);

    expect(await detectApp(root, noGit)).toMatchObject({
      root,
      folder: '',
      isExpo: true,
      onDevice: { configDir: '.rnstorybook', version: '10.7.1' },
      web: null,
      ci: 'GitHub Actions',
      defaultBranch: { name: 'main', isGuess: true },
      targus: 'npx targus',
      opening: { switches: { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' }, openedBy: 'App.tsx' },
    });
  });

  it('does not take the Expo of another app in a monorepo for its own', async () => {
    const root = await writeAppDir({
      ...expoAppFiles,
      'package.json': packageJson({ devDependencies: { '@storybook/react-native': '10' } }),
      'node_modules/expo/package.json': packageJson({ version: '57.0.0' }),
    });

    expect((await detectApp(root, noGit)).isExpo).toBe(false);
  });

  it('finds a bare app, with its Storybook where metro.config.js says', async () => {
    const root = await writeAppDir({
      'package.json': packageJson({
        dependencies: { 'react-native': '0.86.3' },
        devDependencies: { '@storybook/react-native': '^10.4.0' },
        scripts: { storybook: 'STORYBOOK_ENABLED=1 react-native start' },
      }),
      'metro.config.js': `withStorybook(config, {
        enabled: process.env.STORYBOOK_ENABLED === '1',
        configPath: path.resolve(__dirname, './tools/storybook'),
      });`,
      'tools/storybook/main.ts': '',
    });

    expect(await detectApp(root, noGit)).toMatchObject({
      isExpo: false,
      onDevice: { configDir: 'tools/storybook', version: '10.4.0' },
      opening: { switches: { STORYBOOK_ENABLED: '1' } },
    });
  });

  it('does not take what only configures Storybook for a switch', async () => {
    const root = await writeAppDir({
      ...expoAppFiles,
      'App.tsx': 'process.env.STORYBOOK_WS_HOST;',
    });

    expect((await detectApp(root, noGit)).opening).toEqual({ switches: {}, openedBy: null });
  });
});

describe('detectApp and the web', () => {
  const web = {
    'package.json': packageJson({
      devDependencies: { storybook: '^10.6.0' },
      scripts: { 'storybook:build': 'storybook build -o dist/storybook --quiet' },
    }),
    '.storybook/main.ts': "framework: '@storybook/react-native-web-vite'",
  };

  it('finds the web Storybook, the script that builds it and where to', async () => {
    const root = await writeAppDir({ ...web, 'pnpm-lock.yaml': '' });

    expect(await detectApp(root, noGit)).toMatchObject({
      onDevice: null,
      web: {
        version: '10.6.0',
        buildCommand: 'pnpm storybook:build',
        outputDir: 'dist/storybook',
      },
    });
  });

  it('knows a .storybook folder of the device from one for the web', async () => {
    const root = await writeAppDir({
      ...web,
      'package.json': packageJson({ devDependencies: { '@storybook/react-native': '10.0.0' } }),
      '.storybook/main.ts': "import type { StorybookConfig } from '@storybook/react-native';",
    });

    expect(await detectApp(root, noGit)).toMatchObject({
      onDevice: { configDir: '.storybook' },
      web: null,
    });
  });
});

describe('detectApp and the repository', () => {
  it('reads the lockfile and the CI at the top of a monorepo', async () => {
    const top = await writeAppDir({
      'yarn.lock': '__metadata:\n  version: 8\n',
      '.circleci/config.yml': '',
    });
    const root = path.join(top, 'apps/mobile');
    await addFiles(root, { ...expoAppFiles, 'package-lock.json': '' });
    const { exec } = createFakeExec({
      '--show-toplevel': `${top}\n`,
      '--show-prefix': 'apps/mobile/\n',
      'symbolic-ref': 'origin/develop\n',
    });

    const app = await detectApp(root, exec);

    expect(app).toMatchObject({
      repoRoot: top,
      folder: 'apps/mobile',
      ci: 'CircleCI',
      defaultBranch: { name: 'develop', isGuess: false },
    });
    // The lockfile nearest to the app wins.
    expect(app.packageManager.name).toBe('npm');
  });

  it.each([
    [{ 'yarn.lock': '# yarn lockfile v1' }, 'yarn install --frozen-lockfile'],
    [{ 'yarn.lock': '__metadata:' }, 'yarn install --immutable'],
    [{ 'bun.lock': '' }, 'bun install --frozen-lockfile'],
    [{ 'bun.lockb': '' }, 'bun install --frozen-lockfile'],
    [{}, 'npm ci'],
  ])('installs from %j in CI', async (files, ciInstall) => {
    const root = await writeAppDir({ ...without(expoAppFiles, 'package-lock.json'), ...files });

    expect((await detectApp(root, noGit)).packageManager.ciInstall).toBe(ciInstall);
  });

  it.each([
    ['yarn@1.22.22', 'yarn install --frozen-lockfile'],
    ['yarn@4.12.0', 'yarn install --immutable'],
    ['pnpm@10.1.0', 'pnpm install --frozen-lockfile'],
  ])('believes packageManager %s over a lockfile', async (packageManager, ciInstall) => {
    const root = await writeAppDir({
      ...expoAppFiles,
      'package.json': packageJson({
        packageManager,
        dependencies: { '@storybook/react-native': '10' },
      }),
    });

    expect((await detectApp(root, noGit)).packageManager.ciInstall).toBe(ciInstall);
  });
});

describe('detectApp and its surroundings', () => {
  it('knows other CI services, and GitHub Actions over them', async () => {
    const root = await writeAppDir({ ...expoAppFiles, 'bitrise.yml': '' });

    expect((await detectApp(root, noGit)).ci).toBe('another CI service');
    await addFiles(root, { '.github/workflows/test.yml': '' });
    expect((await detectApp(root, noGit)).ci).toBe('GitHub Actions');
  });

  it("knows EAS by the workflows in the app's own folder", async () => {
    const top = await writeAppDir({});
    const root = path.join(top, 'apps/mobile');
    await addFiles(root, { ...expoAppFiles, '.eas/workflows/build.yml': '' });
    const { exec } = createFakeExec({ '--show-toplevel': `${top}\n` });

    expect((await detectApp(root, exec)).ci).toBe('EAS Workflows');
  });

  it('types the script of a checkout install as npm needs it', async () => {
    const root = await writeAppDir({
      ...expoAppFiles,
      'package.json': packageJson({
        scripts: { targus: 'node ../targus/bin.js' },
        dependencies: { '@storybook/react-native': '10' },
      }),
    });

    expect((await detectApp(root, noGit)).targus).toBe('npm run targus --');
  });
});

describe('detectApp with nothing to capture', () => {
  it('says that there is no app here', async () => {
    const root = await writeAppDir({});

    await expect(detectApp(root, noGit)).rejects.toThrow(`no package.json in ${root}`);
  });

  it('says how to add a Storybook, or where the repository has one', async () => {
    const root = await writeAppDir({ 'package.json': '{}' });
    const { exec } = createFakeExec({
      'ls-files': 'apps/mobile/.rnstorybook/main.ts\napps/mobile/.storybook/main.ts\n',
    });

    await expect(detectApp(root, noGit)).rejects.toThrow('npm create storybook@latest');
    await expect(detectApp(root, exec)).rejects.toThrow('run this in `apps/mobile`, which has one');
  });
});

describe('detectApp and the default branch', () => {
  const defaultBranch = async (answers: Record<string, string>) =>
    (await detectApp(await writeAppDir(expoAppFiles), createFakeExec(answers).exec)).defaultBranch;

  it('asks origin when the checkout was not cloned', async () => {
    expect(
      await defaultBranch({ 'ls-remote --symref': 'ref: refs/heads/master\tHEAD\nabc\tHEAD\n' }),
    ).toEqual({ name: 'master', isGuess: false });
  });

  it('guesses from the branches that are there, and says so', async () => {
    expect(await defaultBranch({ 'branch --format': 'my-change\nmaster\n' })).toEqual({
      name: 'master',
      isGuess: true,
    });
  });
});

describe('detectApp and what builds the web Storybook', () => {
  const buildOf = async (scripts: Record<string, string>) => {
    const root = await writeAppDir({
      'package.json': packageJson({ scripts, devDependencies: { storybook: '10' } }),
      '.storybook/main.ts': '',
    });
    return (await detectApp(root, noGit)).web?.buildCommand;
  };

  it('never takes a script that publishes what it built', async () => {
    const deploy = { 'deploy-storybook': 'storybook build && gh-pages -d storybook-static' };

    expect(await buildOf({ ...deploy, 'build-storybook': 'storybook build' })).toBe(
      'npm run build-storybook',
    );
    expect(await buildOf(deploy)).toBe('npx storybook build');
  });

  it('prefers the usual name, and takes one that prepares the build', async () => {
    expect(
      await buildOf({ docs: 'storybook build --docs', 'storybook:build': 'storybook build' }),
    ).toBe('npm run storybook:build');
    expect(await buildOf({ sb: 'node tokens.js && storybook build -o out' })).toBe('npm run sb');
  });
});
