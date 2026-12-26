import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import { compareModules, SourceModules } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withTargusMetro, type MetroConfig } from './index.ts';
import {
  fakeGraph,
  fakeModule,
  storybookApp,
  storyContext,
  type FakeFiles,
} from './metro-graph.fake.ts';
import type { MetroGraph, MetroModule, Serializer, SerializerOptions } from './metro-types.ts';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'targus-metro-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const codeOf = (module: MetroModule) =>
  module.output.map(({ data }) => (data as { code: string } | null)?.code ?? '').join('');

/** Joins the code of the bundle, as Metro would. */
const joined: Serializer = (_entry, preModules, graph) =>
  [...preModules, ...graph.dependencies.values()].map(codeOf).join('\n');

/** The list in `bundle`, or null when it has none. */
function listIn(bundle: unknown): SourceModules | null {
  const [, checksum, length, text = ''] =
    /"targus-modules:1:([^:]+):(\d+):([^"]*)"/.exec(String(bundle)) ?? [];
  if (checksum === undefined) return null;
  expect(text).toHaveLength(Number(length));
  return SourceModules.parse(JSON.parse(gunzipSync(Buffer.from(text, 'base64')).toString()));
}

const wrapped = (serializer: Serializer = joined) =>
  withTargusMetro({ serializer: { customSerializer: serializer } }).serializer.customSerializer;

function bundle(graph: MetroGraph, options: Partial<SerializerOptions> = {}) {
  const preModules = [fakeModule('__prelude__', 'var __DEV__=false', [], 'js/script/virtual')];
  const serialized = wrapped()('', preModules, graph, {
    dev: false,
    projectRoot: root,
    ...options,
  });
  return { serialized, preModules };
}

function list(files: FakeFiles): SourceModules {
  const found = listIn(bundle(fakeGraph(root, files)).serialized);
  if (found === null) throw new Error('the bundle has no list');
  return found;
}

const affectedBy = (files: FakeFiles) =>
  compareModules(list(storybookApp), list({ ...storybookApp, ...files }));

describe('withTargusMetro on a bundle with a Storybook', () => {
  it('writes the modules, with paths from the working directory, into the bundle', () => {
    const { modules, entry, storyIndex, parts } = list(storybookApp);

    expect(modules.map(([name]) => name)).toEqual(Object.keys(storybookApp).sort());
    expect(modules[entry]?.[0]).toBe('index.ts');
    expect(storyIndex.map((index) => modules[index]?.[0])).toEqual([storyContext]);
    expect(modules.find(([name]) => name === 'src/Button.stories.tsx')?.[2]).toEqual([null]);
    expect(Object.keys(parts)).toEqual(['preludes']);
  });

  it('says which stories a change reaches', () => {
    expect([...affectedBy({ 'src/Card.stories.tsx': ['card(2)'] }).affected]).toEqual([
      'src/Card.stories.tsx',
    ]);
    expect(affectedBy({ '.rnstorybook/preview.tsx': ['preview(2)'] }).shared).not.toBeNull();
    expect(affectedBy({}).changed).toEqual([]);
  });

  it('adds the module to the array Metro makes the source map from', () => {
    const { preModules } = bundle(fakeGraph(root, storybookApp));

    expect(preModules.map((module) => module.path)).toEqual(['__prelude__', '__targus_modules__']);
    expect(preModules[1]?.getSource().toString()).toContain('globalThis.__TARGUS_MODULES__=');
  });

  it('does not see the folder the app was built in', () => {
    const inside = { ...storybookApp, 'src/Card.stories.tsx': [`card("${root}/a.js")`] as const };
    const { modules } = list(inside);
    const elsewhere = path.join(root, 'elsewhere');
    vi.spyOn(process, 'cwd').mockReturnValue(elsewhere);
    const moved = {
      ...storybookApp,
      'src/Card.stories.tsx': [`card("${elsewhere}/a.js")`] as const,
    };

    const { serialized } = bundle(fakeGraph(elsewhere, moved), { projectRoot: elsewhere });

    expect(listIn(serialized)?.modules).toEqual(modules);
  });

  it('falls back to the source of a module without compiled code', () => {
    const graph = fakeGraph(root, storybookApp);
    const card = path.join(root, 'src/Card.stories.tsx');
    const withOutput = (output: MetroModule['output']) => {
      const module = { ...fakeModule(card, ''), output };
      const dependencies = new Map([...graph.dependencies, [card, module]]);
      return listIn(bundle({ ...graph, dependencies }).serialized)?.modules;
    };

    expect(withOutput([{ type: 'css', data: null }])).toEqual(withOutput([]));
    expect(withOutput([])).not.toEqual(list(storybookApp).modules);
  });
});

describe('withTargusMetro and images', () => {
  const write = (file: string, content: string) => {
    mkdirSync(path.join(root, 'img'), { recursive: true });
    writeFileSync(path.join(root, 'img', file), content);
  };

  /** The hash of `img/icon.png`, whose compiled code never changes. */
  function iconHash(): string | undefined {
    const icon = path.join(root, 'img/icon.png');
    const graph = fakeGraph(root, storybookApp);
    const module = fakeModule(icon, 'asset()', [], 'js/module/asset');
    const dependencies = new Map([...graph.dependencies, [icon, module]]);
    const found = listIn(bundle({ ...graph, dependencies }).serialized);
    return found?.modules.find(([name]) => name === 'img/icon.png')?.[1];
  }

  it('sees a change in any size of the image, and no other file', () => {
    write('icon.png', 'one');
    write('icon@2x.png', 'two');
    const before = iconHash();

    write('icon-large.png', 'another image');
    write('icon.webp', 'another type');
    expect(iconHash()).toBe(before);
    write('icon@2x.png', 'edited');
    const edited = iconHash();
    write('icon@3x.ios.png', 'added');

    expect(new Set([before, edited, iconHash()]).size).toBe(3);
  });
});

describe('withTargusMetro on any other bundle', () => {
  it('leaves a development bundle and one without a Storybook as they are', () => {
    const app: FakeFiles = { 'index.ts': ['start()', 'App.tsx'], 'App.tsx': ['app()'] };
    for (const [files, dev] of [
      [storybookApp, true],
      [app, false],
    ] as const) {
      const graph = fakeGraph(root, files);
      const { serialized, preModules } = bundle(graph, { dev });

      expect(preModules).toHaveLength(1);
      expect(serialized).toBe(joined('', preModules, graph, { dev, projectRoot: root }));
    }
  });

  it('bundles without a list, with a warning, when it cannot make one', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue();
    const { serialized } = bundle(
      fakeGraph(root, { ...storybookApp, 'src/Card.stories.tsx': ['card()', 'src/gone.ts'] }),
    );

    expect(listIn(serialized)).toBeNull();
    expect(serialized).toContain('card()');
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/^targus: cannot list the modules .*gone\.ts is imported/)],
    ]);
  });

  it('passes an error of the serializer on', () => {
    const failing = wrapped(() => {
      throw new Error('no space left');
    });

    expect(() =>
      failing('', [], fakeGraph(root, storybookApp), { dev: false, projectRoot: root }),
    ).toThrow('no space left');
  });
});

describe('withTargusMetro without a serializer in the config', () => {
  function installMetro(folder: string): void {
    const metro = path.join(root, 'node_modules/metro');
    for (const [name, code] of [
      ['DeltaBundler/Serializers/baseJSBundle', '(entry, pre, graph) => ({ pre, graph })'],
      [
        'lib/bundleToString',
        '({ pre }) => ({ code: pre.map((m) => m.output[0].data.code).join("\\n") })',
      ],
    ] as const) {
      const file = path.join(metro, folder, `${name}.js`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, `module.exports = { default: ${code} };`);
    }
  }

  it.each(['private', 'src'])('bundles as Metro does, whose code is in %s/', (folder) => {
    installMetro(folder);
    const config: MetroConfig = { projectRoot: root };

    const code = withTargusMetro(config).serializer?.customSerializer?.(
      '',
      [],
      fakeGraph(root, storybookApp),
      {
        dev: false,
        projectRoot: root,
      },
    );

    expect(listIn(code)?.modules).toHaveLength(6);
  });

  it('leaves the config as it is, with a warning, when there is no Metro', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue();
    const config = { projectRoot: root };

    expect(withTargusMetro(config)).toBe(config);
    expect(withTargusMetro({ serializer: null })).toEqual({ serializer: null });
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
