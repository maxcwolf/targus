import { describe, expect, it } from 'vitest';

import {
  chromaticEntry,
  createFakeExec,
  expoAppFiles,
  packageJson,
  writeAppDir,
} from './app-dir.fake.ts';
import { detectApp } from './detect-app.ts';
import type { StorybookOpening } from './opening.ts';

const devDependencies = { '@storybook/react-native': '10' };

/** What opens Storybook in an Expo app whose `App.tsx` does not say, plus `files`. */
async function openingOf(files: Record<string, string>): Promise<StorybookOpening> {
  const root = await writeAppDir({
    ...expoAppFiles,
    'App.tsx': 'export default Home;\n',
    ...files,
  });
  return (await detectApp(root, createFakeExec({}).exec)).opening;
}

const scripts = (all: Record<string, string>): Record<string, string> => ({
  'package.json': packageJson({ scripts: all, devDependencies }),
});

const metro = (wrapper: string, options: string): Record<string, string> => ({
  'metro.config.js': `const { withStorybook } = require('@storybook/react-native/${wrapper}');
module.exports = withStorybook(config, { ${options} });`,
});
const enabledBySwitch = "enabled: process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true'";

const isOn = { EXPO_PUBLIC_STORYBOOK_ENABLED: 'true' };

describe('findOpening', () => {
  it.each([
    ['plain', 'STORYBOOK_ENABLED=true expo start'],
    ['quoted', "cross-env STORYBOOK_ENABLED='true' expo start"],
    ['double quoted', 'cross-env STORYBOOK_ENABLED="true" expo start'],
    ['escaped', 'cross-env STORYBOOK_ENABLED=\\"true\\" expo start'],
  ])('knows a %s variable of a script', async (_, start) => {
    expect(await openingOf(scripts({ storybook: start }))).toEqual({
      switches: { STORYBOOK_ENABLED: 'true' },
      openedBy: 'package.json',
    });
  });

  it('reads app.config, and a root layout of Expo Router', async () => {
    const read = "const on = process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true';";

    expect(await openingOf({ 'app.config.js': read })).toEqual({
      switches: isOn,
      openedBy: 'app.config.js',
    });
    expect(await openingOf({ 'app/_layout.tsx': read })).toEqual({
      switches: isOn,
      openedBy: 'app/_layout.tsx',
    });
  });

  it('takes a variable that turns Storybook off with "false" for one that is on', async () => {
    const file = { 'App.tsx': "process.env.STORYBOOK !== 'false'" };

    expect((await openingOf(file)).switches).toEqual({ STORYBOOK: 'true' });
  });

  it('needs no variable for an app that is only a Storybook', async () => {
    expect(await openingOf({ 'App.tsx': "export { default } from './.rnstorybook';\n" })).toEqual({
      switches: {},
      openedBy: 'App.tsx',
    });
  });

  it("knows Storybook's wrapper that replaces the entry file", async () => {
    expect(await openingOf(metro('withStorybook', ''))).toEqual({
      switches: { STORYBOOK_ENABLED: 'true' },
      openedBy: 'metro.config.js',
    });
    expect((await openingOf(metro('withStorybook', enabledBySwitch))).switches).toEqual(isOn);
  });
});

describe('findOpening in an app that opens on its own screen', () => {
  it('does not take a Storybook that is only a route for one', async () => {
    const files = {
      'app/index.tsx': 'export default Home;\n',
      'app/storybook.tsx': "export { default } from '../.rnstorybook';\n",
    };

    expect(await openingOf(files)).toEqual({ switches: {}, openedBy: null });
  });

  it('does not take what only bundles Storybook for what opens it', async () => {
    const files = {
      ...metro('metro/withStorybook', enabledBySwitch),
      ...scripts({ storybook: 'EXPO_PUBLIC_STORYBOOK_ENABLED=true expo start' }),
    };

    expect(await openingOf(files)).toEqual({ switches: isOn, openedBy: null });
  });

  it("does not set what connects an app to Chromatic's machines", async () => {
    const files = {
      'App.tsx': "process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true'",
      '.rnstorybook/index.tsx': chromaticEntry,
    };

    expect((await openingOf(files)).switches).toEqual(isOn);
  });

  it('does not believe a comment', async () => {
    expect(await openingOf({ 'App.tsx': '// process.env.STORYBOOK_ENABLED\n' })).toEqual({
      switches: {},
      openedBy: null,
    });
  });
});
