import path from 'node:path';

import { firstFile, sourceNames, type AppFile, type PackageJson } from './app-files.ts';
import { maskComments } from './source-text.ts';

/** What makes the built app open Storybook when it starts, which is what targus captures. */
export interface StorybookOpening {
  /** What the app is bundled with: the variables its files read, with the values they look for. */
  readonly switches: Readonly<Record<string, string>>;
  /** The file that was found to open Storybook; null when none was. */
  readonly openedBy: string | null;
}

/** The names of what only configures Storybook, or connects it to Chromatic, rather than opens it. */
const notASwitch = /STORYBOOK_(?:WS|WEBSOCKET|DISABLE|SERVER)|_(?:HOST|PORT|URL)$/;
const readSwitch = /process\.env\.(\w*(?:STORYBOOK|TARGUS)\w*)(?:\s*[!=]==?\s*['"]([\w-]+)['"])?/g;
/** `NAME=value` in a script, whose quotes JSON may have escaped. */
const setSwitch = /\b(\w*STORYBOOK\w*)=\\?['"]?([\w-]+)/g;

type Switch = readonly [name: string, value: string];

/** The variables a file reads. One that is compared with `false` is on with anything else. */
function readIn({ text }: AppFile): Switch[] {
  return [...maskComments(text).matchAll(readSwitch)]
    .map(([, name = '', value = 'true']): Switch => [name, value === 'false' ? 'true' : value])
    .filter(([name]) => !notASwitch.test(name));
}

function setIn(scripts: PackageJson['scripts']): Switch[] {
  return Object.values(scripts)
    .flatMap((command) => [...command.matchAll(setSwitch)])
    .map(([, name = '', value = '']): Switch => [name, value])
    .filter(([name, value]) => !notASwitch.test(name) && value !== 'false' && value !== '0');
}

const opens = ([name]: Switch): boolean => name.includes('STORYBOOK');

/** Whether a file shows Storybook and nothing else: its folder is all that it imports of the app. */
function isOnlyStorybook({ text }: AppFile, configDir: string): boolean {
  const code = maskComments(text);
  const imported = [...code.matchAll(/(?:\bfrom|\bimport|\brequire\()\s*['"](\.[^'"]*)['"]/g)];
  const isStorybook = ([, name = '']: RegExpExecArray): boolean =>
    path.normalize(name).split(path.sep).join('/').includes(path.basename(configDir));
  return imported.length > 0 && imported.every(isStorybook) && !code.includes('process.env');
}

/** Storybook's wrapper that puts Storybook in the place of the app's entry file (10.4 and later). */
const swapsEntry = /['"]@storybook\/react-native\/withStorybook['"]/;

async function filesOf(root: string, app: PackageJson): Promise<AppFile[]> {
  const names = [
    ...['', 'src'].flatMap((dir) => [sourceNames(dir, 'App'), sourceNames(dir, 'index')]),
    ...['app', 'src/app'].flatMap((dir) => [
      sourceNames(dir, '_layout'),
      sourceNames(dir, 'index'),
    ]),
    sourceNames('', 'app.config'),
    ...(app.main === undefined ? [] : [[app.main, ...sourceNames('', app.main)]]),
  ];
  const files = await Promise.all(names.map((candidates) => firstFile(root, candidates)));
  return files.filter((file) => file !== null);
}

interface OpeningInput {
  readonly root: string;
  readonly app: PackageJson;
  readonly metro: AppFile | null;
  readonly configDir: string;
}

/**
 * Look for what makes the app open Storybook: a variable that one of its first files, the Metro
 * config or a script knows, or an entry file with nothing but Storybook. A variable that only
 * `metro.config.js` reads does not count: with Storybook's older wrapper it says whether Storybook
 * is in the bundle, not whether the app opens it.
 */
export async function findOpening({
  root,
  app,
  metro,
  configDir,
}: OpeningInput): Promise<StorybookOpening> {
  const files = await filesOf(root, app);
  const config = await Promise.all(
    ['index', 'preview'].map((name) => firstFile(root, sourceNames(configDir, name))),
  );
  const isSwapped = metro !== null && swapsEntry.test(maskComments(metro.text));
  const inMetro = metro === null ? [] : readIn(metro);
  const inScripts = setIn(app.scripts);
  const found = [
    ...files.flatMap(readIn),
    ...inMetro,
    ...config.flatMap((file) => (file === null ? [] : readIn(file))),
    ...inScripts,
    // What the wrapper itself reads, when its options name no other.
    ...(isSwapped && !inMetro.some(opens) ? [['STORYBOOK_ENABLED', 'true'] as const] : []),
  ];
  const byApp = files.find((file) => readIn(file).some(opens) || isOnlyStorybook(file, configDir));
  const byScript = inScripts.some(([name]) => !inMetro.some(([read]) => read === name));
  return {
    // The first one wins: a file knows better than a script which value it looks for.
    switches: Object.fromEntries([...found].reverse()),
    openedBy: byApp?.path ?? (isSwapped ? metro.path : null) ?? (byScript ? 'package.json' : null),
  };
}

/** How to make an app open Storybook, for one in which nothing was found that does. */
export function howToOpen(isExpo: boolean, configDir: string): string {
  const folder = `./${configDir}`;
  return isExpo
    ? `make this the entry file, index.js, and name it as "main" in package.json:
import { registerRootComponent } from 'expo';
if (process.env.EXPO_PUBLIC_STORYBOOK_ENABLED === 'true') {
  registerRootComponent(require('${folder}').default);
} else {
  require('expo-router/entry'); // or: registerRootComponent(require('./App').default);
}`
    : `in metro.config.js take withStorybook from '@storybook/react-native/withStorybook', which opens
Storybook in place of the app when STORYBOOK_ENABLED is true (Storybook 10.4 or later), and end
${configDir}/index with AppRegistry.registerComponent('<your app>', () => StorybookUI);`;
}

/** The variable `howToOpen` names, for the scripts of an app that is still to be changed. */
export const openingVariable = (isExpo: boolean): string =>
  isExpo ? 'EXPO_PUBLIC_STORYBOOK_ENABLED' : 'STORYBOOK_ENABLED';
