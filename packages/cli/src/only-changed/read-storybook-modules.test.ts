import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { shortHash } from '../storybook/list-vite-modules.ts';
import { onlyChangedGuide, type FoundModules } from './module-list.ts';
import { fakeApp, fakeModules } from './modules.fake.ts';
import { readStorybookModules } from './read-storybook-modules.ts';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-storybook-modules-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const list = fakeModules(fakeApp, { vite: '8' });
const page = (hash: string, extra = '') =>
  `<link rel="modulepreload" href="./assets/a-${hash}.js"><link rel="stylesheet" href="./own.css">` +
  `<script type="module" src="./assets/a-${hash}.js"></script>${extra}`;

/** A Storybook as `storybook build` writes it, whose one asset has `hash` in its name. */
async function writeStorybook(hash: string, files: Readonly<Record<string, string>> = {}) {
  await rm(dir, { recursive: true, force: true });
  const all = {
    'targus-modules.json': JSON.stringify({
      list,
      written: [[`assets/a-${hash}.js`, 'made of a', [1]]],
    }),
    'iframe.html': page(hash),
    [`assets/a-${hash}.js`]: `code of assets/a-${hash}.js\n//# sourceMappingURL=a-${hash}.js.map`,
    [`assets/a-${hash}.js.map`]: `map ${hash}`,
    '.vite/manifest.json': `manifest ${hash}`,
    'project.json': `built ${hash}`,
    'index.json': `stories ${hash}`,
    'index.html': `manager ${hash}`,
    'preview-stats.json': `stats ${hash}`,
    'sb-manager/globals.js': `manager ${hash}`,
    'sb-addons/a/manager.js': `manager ${hash}`,
    'fonts/own.woff2': 'font',
    ...files,
  };
  for (const [name, content] of Object.entries(all)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), content);
  }
}

const partsOf = (found: FoundModules) => ('modules' in found ? found.modules.parts : found);

describe('readStorybookModules', () => {
  it('adds the static files to the list, and the page without the names Vite gave', async () => {
    await writeStorybook('111');
    const before = await readStorybookModules(dir);
    await writeStorybook('222');
    const after = await readStorybookModules(dir);

    expect(partsOf(after)).toEqual(partsOf(before));
    expect(partsOf(before)).toEqual({
      vite: '8',
      'static:fonts/own.woff2': shortHash('font'),
      'static:iframe.html': shortHash(
        '<link rel="stylesheet" href="./own.css"><script type="module" src="./assets/"></script>',
      ),
    });
  });

  it('compares a file of the bundle without the names Vite gave', async () => {
    await writeStorybook('111');
    const found = await readStorybookModules(dir);

    expect('modules' in found && found.modules.files).toEqual([
      ['assets/a-111.js', 'made of a', shortHash('code of assets/'), [1]],
    ]);
  });

  it.each(['stats.json', 'assets/sprite.svg'])(
    'counts %s, which no module refers to, for every story',
    async (name) => {
      await writeStorybook('111', { [name]: 'mine' });

      expect(partsOf(await readStorybookModules(dir))).toMatchObject({
        [`static:${name}`]: shortHash('mine'),
      });
    },
  );

  it('sees a change of the page itself, such as in preview-head.html', async () => {
    await writeStorybook('111');
    const before = partsOf(await readStorybookModules(dir));
    await writeStorybook('111', { 'iframe.html': page('111', '<style>a{}</style>') });

    expect(partsOf(await readStorybookModules(dir))).not.toEqual(before);
  });
});

describe('readStorybookModules without a list', () => {
  it.each([
    [
      {},
      'this Storybook was built without the @targus/cli addon, which works with Vite. Add it to ' +
        '.storybook/main. If it is there, `storybook build` could not find the package: install ' +
        `it as a dev dependency. See ${onlyChangedGuide}`,
    ],
    [
      { 'targus-modules.json': '{"error":"no Vite 5"}' },
      'the @targus/cli addon has no list: no Vite 5',
    ],
    [
      { 'targus-modules.json': '{"list":{"version":2},"written":[]}' },
      'targus-modules.json is not one this version of the CLI can read',
    ],
  ])('says why there is no list in %j', async (files, missing) => {
    for (const [name, content] of Object.entries(files)) {
      await writeFile(path.join(dir, name), content);
    }
    expect(await readStorybookModules(dir)).toEqual({ missing });
  });

  it('has no list of a Storybook at an address', async () => {
    expect(await readStorybookModules('http://localhost:6006')).toEqual({
      missing: '--storybook is an address. Pass the directory `storybook build` wrote',
    });
  });
});
