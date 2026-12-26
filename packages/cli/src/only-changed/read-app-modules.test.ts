import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { compareModules } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Exec } from '../adapters/exec.adapter.ts';
import { shortHash } from '../storybook/list-vite-modules.ts';
import { hashApp } from './hash-app.ts';
import { findOrExplain, onlyChangedGuide, packModules } from './module-list.ts';
import { fakeApp, fakeModules } from './modules.fake.ts';
import { findModules, readAppModules } from './read-app-modules.ts';

let app: string;

beforeEach(async () => {
  app = await mkdtemp(path.join(tmpdir(), 'targus-app-modules-'));
});

afterEach(async () => {
  await rm(app, { recursive: true, force: true });
});

const list = fakeModules(fakeApp, { preludes: 'p' });
const base64 = Buffer.from(packModules(list)).toString('base64');
const marked = (text: string, checksum = shortHash(text)) =>
  `targus-modules:1:${checksum}:${text.length}:${text}`;
const bundleOf = (...parts: string[]) => Buffer.from(['\u0000code', ...parts, 'end'].join('"'));

describe('findModules', () => {
  it('finds the list between other code', () => {
    expect(findModules(bundleOf(marked(base64)))).toEqual(list);
  });

  it.each([
    ['there is none', bundleOf('no list')],
    ['the checksum is wrong', bundleOf(marked(base64, '0'.repeat(16)))],
    ['it is cut off', bundleOf(marked(base64)).subarray(0, 200)],
    ['it is of a later version', bundleOf(marked(base64).replace(':1:', ':2:'))],
    ['it is no list', bundleOf(marked('bm90IGEgbGlzdA=='))],
    ['there are two, of which the app runs one', bundleOf(marked(base64), marked(base64))],
  ])('is null when %s', (_why, bundle) => {
    expect(findModules(bundle)).toBeNull();
  });

  it('ignores the marker where no list follows it, as in the code that looks for it', () => {
    expect(findModules(bundleOf('targus-modules:1:', marked(base64)))).toEqual(list);
  });
});

const programBytes = (rest: string) =>
  Buffer.concat([Buffer.from('cffaedfe', 'hex'), Buffer.from(rest)]);

/** Xcode's tools, where a program is its code, then `|` and what each build writes anew. */
const strip: Exec = async (_file, args) => {
  const file = args.at(-1) ?? '';
  const [code = ''] = (await readFile(file)).toString('latin1').split('|');
  await writeFile(file, code, 'latin1');
  return { stdout: Buffer.from(''), stderr: '' };
};
const noTools: Exec = () => Promise.reject(new Error('no Xcode'));

async function writeApp(files: Readonly<Record<string, string | Buffer>>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(app, name)), { recursive: true });
    await writeFile(path.join(app, name), content);
  }
}

describe('hashApp', () => {
  it('leaves out what a rebuild changes and what the module list covers', async () => {
    await writeApp({
      'main.jsbundle': 'js',
      'assets/src/icon@2x.png': 'image',
      'assets/__node_modules/box/back.ios.png': 'image',
      'assets/apps/one/logo.png': 'image',
      'assets/web/icon.png': "the app's own",
      'assets/web/index.html': "the app's own",
      'icon.png': "the app's own",
      '_CodeSignature/CodeResources': 'signature',
      'EXUpdates.bundle/app.manifest': 'time',
      'Frameworks/A.framework/_CodeSignature/CodeResources': 'signature',
      'Info.plist': 'plist',
      'Assets.car': 'car',
    });
    const images = ['src/icon.png', '../../node_modules/box/back.ios.png', 'logo.png'];
    expect(await hashApp(app, images, strip)).toEqual({
      'assets/web/icon.png': shortHash("the app's own"),
      'assets/web/index.html': shortHash("the app's own"),
      'icon.png': shortHash("the app's own"),
      'Assets.car': shortHash('car'),
      'Info.plist': shortHash('plist'),
    });
  });

  it('compares a program by its code, and as it is without the tools for that', async () => {
    await writeApp({ Example: programBytes('code|built at 9:00') });
    const morning = [await hashApp(app, [], strip), await hashApp(app, [], noTools)];
    await writeApp({ Example: programBytes('code|built at 9:41') });
    const later = [await hashApp(app, [], strip), await hashApp(app, [], noTools)];
    await writeApp({ Example: programBytes('other|built at 9:41') });

    expect(later[0]).toEqual(morning[0]);
    expect(later[1]).not.toEqual(morning[1]);
    expect(await hashApp(app, [], strip)).not.toEqual(later[0]);
  });

  it('takes a link to a folder as where it points', async () => {
    await writeApp({ 'A.framework/Versions/B/text': 'text' });
    await symlink('B', path.join(app, 'A.framework/Versions/Current'));

    expect(await hashApp(app, [], strip)).toEqual({
      'A.framework/Versions/B/text': shortHash('text'),
      'A.framework/Versions/Current': shortHash('B'),
    });
  });

  it('fails for a link to nothing', async () => {
    await symlink('nowhere', path.join(app, 'link'));
    await expect(hashApp(app, [], strip)).rejects.toThrow('ENOENT');
  });
});

describe('readAppModules', () => {
  it('is the list in the bundle and the files of the native app', async () => {
    await writeApp({ 'main.jsbundle': bundleOf(marked(base64)), 'Info.plist': 'plist' });
    const parts = { preludes: 'p', 'native:Info.plist': shortHash('plist') };

    const source = shortHash(JSON.stringify(list.modules));
    const files = [['main.jsbundle', source, shortHash(bundleOf(marked(base64))), [0]]];
    expect(await readAppModules(app, strip)).toEqual({ modules: { ...list, files, parts } });
  });

  it('shows a change made to the bundle after its modules were compiled', async () => {
    const readBundle = async (...code: string[]) => {
      await writeApp({ 'main.jsbundle': bundleOf(marked(base64), ...code) });
      const found = await readAppModules(app, strip);
      return 'modules' in found ? found.modules : list;
    };
    const before = await readBundle('a');

    expect(compareModules(before, await readBundle('a')).shared).toBeNull();
    expect(compareModules(before, await readBundle('b')).shared).toMatchObject({
      ...{ importPath: ['index.ts', 'main.jsbundle'], rewritten: true },
    });
  });

  it('says what to do when there is no bundle or no list in it', async () => {
    expect(await readAppModules(app, strip)).toEqual({
      missing: 'the app has no main.jsbundle. Build it for release, with its JavaScript in it',
    });
    await writeApp({ 'main.jsbundle': 'code' });
    expect(await readAppModules(app, strip)).toEqual({
      missing: `this app was bundled without withTargusMetro. Add it to metro.config.js: ${onlyChangedGuide}`,
    });
  });
});

describe('findOrExplain', () => {
  it('takes a failure as a missing list, since a capture works without one', async () => {
    const modules = { modules: list };
    expect(await findOrExplain(() => Promise.resolve(modules))).toBe(modules);
    expect(await findOrExplain(() => Promise.reject(new Error('ENOENT')))).toEqual({
      missing: 'the module list could not be read: ENOENT',
    });
  });
});
