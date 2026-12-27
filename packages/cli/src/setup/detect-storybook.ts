import path from 'node:path';

import { firstFile, installedVersion, sourceNames, type PackageJson } from './app-files.ts';
import type { PackageManager } from './package-manager.ts';

/** A Storybook in the app: on the device, or for the web. */
export interface FoundStorybook {
  /** Its config folder, in the app. */
  readonly configDir: string;
  /** The installed version, else the one package.json asks for. */
  readonly version: string;
}

export interface FoundWebStorybook extends FoundStorybook {
  /** The script or command that builds it, and the folder that writes. */
  readonly buildCommand: string;
  readonly outputDir: string;
}

const onDevicePackage = '@storybook/react-native';

const configDirs = ['.rnstorybook', '.storybook'] as const;

/** The version of `name` in the app, whatever its package.json writes before the number. */
async function versionOf(root: string, name: string, app: PackageJson): Promise<string | null> {
  const wanted = app.devDependencies[name] ?? app.dependencies[name];
  const installed = await installedVersion(root, name);
  return installed ?? (wanted === undefined ? null : wanted.replace(/^[^\d]*/, ''));
}

/** Whether a Storybook's `main` file is for the one on the device. */
const isOnDevice = (main: string): boolean => /['"]@storybook\/react-native['"/]/.test(main);

const mainFile = (root: string, dir: string) => firstFile(root, sourceNames(dir, 'main'));

/** A config folder that metro.config.js names, for an app that moved it. */
async function configPathInMetro(root: string): Promise<string | null> {
  const metro = await firstFile(root, sourceNames('', 'metro.config'));
  const named = /configPath:[^'"`\n]*['"`]([^'"`]+)['"`]/.exec(metro?.text ?? '')?.[1];
  return named === undefined ? null : path.normalize(named);
}

export async function findOnDeviceStorybook(
  root: string,
  app: PackageJson,
): Promise<FoundStorybook | null> {
  const version = await versionOf(root, onDevicePackage, app);
  if (version === null) return null;
  const named = await configPathInMetro(root);
  for (const configDir of named === null ? configDirs : [named, ...configDirs]) {
    const main = await mainFile(root, configDir);
    if (main === null) continue;
    if (configDir !== '.storybook' || isOnDevice(main.text)) return { configDir, version };
  }
  return null;
}

/** What a script is usually called that builds the web Storybook and does no more. */
const usualBuild = /^(?:build[-:]storybook|storybook[-:]build)$/;

/** Whether `storybook build` is the last thing a command does: what follows it may publish it. */
const endsWithBuild = (command: string): boolean =>
  /\bstorybook build\b/.test(command.split(/&&|\|\|?|;/).at(-1) ?? '');

/** The app's own script that runs `storybook build`, else the command, and where its output goes. */
function webBuild({ scripts }: PackageJson, manager: PackageManager) {
  const builds = Object.entries(scripts).filter(([, command]) => endsWithBuild(command));
  const [script, command = ''] = builds.find(([name]) => usualBuild.test(name)) ?? builds[0] ?? [];
  return {
    buildCommand: script === undefined ? 'npx storybook build' : `${manager.run} ${script}`,
    outputDir: /(?:-o|--output-dir)[ =]+['"]?([^\s'"]+)/.exec(command)?.[1] ?? 'storybook-static',
  };
}

export async function findWebStorybook(
  root: string,
  app: PackageJson,
  manager: PackageManager,
): Promise<FoundWebStorybook | null> {
  const configDir = '.storybook';
  const main = await mainFile(root, configDir);
  if (main === null || isOnDevice(main.text)) return null;
  const version = (await versionOf(root, 'storybook', app)) ?? 'of an unknown version';
  return { configDir, version, ...webBuild(app, manager) };
}
