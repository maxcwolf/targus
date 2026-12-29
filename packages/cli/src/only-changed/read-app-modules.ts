import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { SourceModules } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import { shortHash } from '../storybook/list-vite-modules.ts';
import { hashApp } from './hash-app.ts';
import { onlyChangedGuide, unpackModules, withParts, type FoundModules } from './module-list.ts';

/** `withTargusMetro` writes `targus-modules:1:<checksum>:<length>:<base64 of the gzipped list>`. */
const marker = 'targus-modules:1:';
const header = /^targus-modules:1:([0-9a-f]{16}):(\d{1,8}):/;
const longestHeader = 64;

/** The list that starts at `start`, or null when it is cut off or something else. */
function listAt(bundle: Buffer, start: number): SourceModules | null {
  const [head, checksum, length] =
    header.exec(bundle.toString('latin1', start, start + longestHeader)) ?? [];
  if (head === undefined) return null;
  const from = start + head.length;
  const text = bundle.toString('latin1', from, from + Number(length));
  return shortHash(text) === checksum ? unpackModules(Buffer.from(text, 'base64')) : null;
}

/**
 * The module list in a JavaScript bundle, plain or Hermes bytecode, which both hold it as text. More
 * than one is as good as none: nothing says which one the app runs.
 */
export function findModules(bundle: Buffer): SourceModules | null {
  const lists: SourceModules[] = [];
  for (let at = bundle.indexOf(marker); at !== -1; at = bundle.indexOf(marker, at + 1)) {
    const list = listAt(bundle, at);
    if (list !== null) lists.push(list);
  }
  const [list] = lists;
  return lists.length === 1 && list !== undefined ? list : null;
}

/**
 * The bundle as a file that every story loads: the same modules make the same bytes, unless something
 * changes them after Metro compiled them.
 */
const bundleFile = (
  bundle: Buffer,
  { modules, entry }: SourceModules,
): SourceModules['files'][number] => [
  'main.jsbundle',
  shortHash(JSON.stringify(modules)),
  shortHash(bundle),
  [entry],
];

const pathsOf = ({ modules }: SourceModules): string[] => modules.map(([name]) => name);

/** What the app at `appPath` was bundled from, with a hash of each file of its native side. */
export async function readAppModules(appPath: string, exec: Exec): Promise<FoundModules> {
  const bundle = await readFile(path.join(appPath, 'main.jsbundle')).catch(() => null);
  if (bundle === null) {
    return {
      missing: 'the app has no main.jsbundle. Build it for release, with its JavaScript in it',
    };
  }
  const modules = findModules(bundle);
  if (modules === null) {
    return {
      missing: `this app was bundled without withTargusMetro. Add it to metro.config.js: ${onlyChangedGuide}`,
    };
  }
  const app = { modules: { ...modules, files: [bundleFile(bundle, modules)] } };
  return withParts(app, 'native', await hashApp(appPath, pathsOf(modules), exec));
}
