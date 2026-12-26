import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { compareModules, type SourceModules } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { build, type InlineConfig, type Plugin } from 'vite';

import { readStorybookModules } from '../only-changed/read-storybook-modules.ts';
import { modulesFileName } from './list-vite-modules.ts';
import { viteFinal } from './preset.ts';

// Each test builds a small Storybook with the real Vite: what it puts in a module, and what it adds
// later, is what the preset has to get right.

const stories = '\0virtual:/@storybook/builder-vite/storybook-stories.js';
const annotations = '\0virtual:/@storybook/builder-vite/project-annotations.js';
/** Larger than Vite puts into the code itself. */
const large = (content: string) => content.repeat(5000);

let root: string;
let files: Record<string, string>;

/** The virtual modules of Storybook's Vite builder. */
const storybook = () => ({
  name: 'storybook',
  resolveId: (id: string) => ([stories, annotations].includes(`\0${id}`) ? `\0${id}` : null),
  load: (id: string) => {
    const importer = (file: string) => `() => import('${root}/ui/src/${file}.stories.js')`;
    if (id === stories) return `export default [${importer('Card')}, ${importer('Form')}];`;
    if (id !== annotations) return null;
    const name = `preview_${String(root.length * 7919)}`;
    return `import * as ${name} from '${root}/ui/.storybook/preview.js'; console.log(${name});`;
  },
});

/** What a project's own `viteFinal` adds, with plugins that run after the addon's. */
interface Built extends InlineConfig {
  readonly late?: Plugin[];
}

/** Build `files` with the folder above `ui/` as the working directory. */
async function buildStorybook({ late = [], ...config }: Built = {}): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), content);
  }
  const rolldownOptions = { external: ['cdn'], input: 'iframe.html' };
  const { plugins, ...withAddon } = viteFinal({
    root: path.join(root, 'ui'),
    configFile: false as const,
    logLevel: 'silent' as const,
    envPrefix: ['VITE_', 'STORYBOOK_'],
    ...config,
    plugins: [storybook()],
    build: { outDir: 'out', ...config.build, rolldownOptions },
  });
  await build({ ...withAddon, plugins: [...plugins, ...late] });
}

/** The list of such a build, as the CLI reads it, and what the addon wrote. */
async function listOf(config: Built = {}): Promise<{ list: SourceModules; text: string }> {
  await buildStorybook(config);
  const out = path.join(root, 'ui/out');
  const text = await readFile(path.join(out, modulesFileName), 'utf8');
  const found = await readStorybookModules(out);
  if (!('modules' in found)) throw new Error(found.missing);
  return { list: found.modules, text };
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'targus-preset-')));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  files = {
    'ui/iframe.html': '<html><body><script type="module" src="./app.js"></script></body></html>',
    'ui/app.js':
      `import '${annotations.slice(1)}'; import stories from '${stories.slice(1)}'; ` +
      `console.log(stories, import.meta.env.VITE_TITLE, API_URL);`,
    'ui/.storybook/preview.js': "import './fonts.css';",
    'ui/.storybook/fonts.css': '@font-face { font-family: F; src: url(./f.woff2) }',
    'ui/.storybook/f.woff2': large('font'),
    'ui/src/Card.stories.js':
      "import card from './card.png'; import cdn from 'cdn'; console.log(card, cdn);",
    'ui/src/card.png': large('card'),
    'ui/src/Form.stories.js':
      "import './form.css'; console.log(new URL('./form.bin', import.meta.url).href);",
    'ui/src/form.css': 'form { color: red }',
    'ui/src/form.bin': large('form'),
  };
  vi.stubEnv('VITE_TITLE', 'A');
  vi.stubEnv('STORYBOOK_BUILD_ID', '1');
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

const withDefine = { define: { API_URL: '"a"', UNUSED_KEY: '"a"' } };

/** What an edit of the files, the environment or the config does to the stories. */
async function after(edit: () => void, config: Built = withDefine, first: Built = withDefine) {
  const before = await listOf(first);
  edit();
  const { list } = await listOf(config);
  const { affected, shared, parts } = compareModules(before.list, list);
  return {
    affected: [...affected].sort(),
    shared: shared?.importPath.at(-1) ?? null,
    parts: parts.map(({ name }) => name),
  };
}

const nothing = { affected: [], shared: null, parts: [] };
const card = 'ui/src/Card.stories.js';
const form = 'ui/src/Form.stories.js';

describe('the Storybook preset', () => {
  it('lists every module, with paths from the working directory', async () => {
    const { list, text } = await listOf(withDefine);
    const paths = list.modules.map(([name]) => name);

    expect(list.modules[list.entry]?.[0]).toBe('ui/iframe.html');
    expect(paths).toEqual(
      expect.arrayContaining([card, 'ui/src/form.css', 'cdn', stories.slice(1)]),
    );
    expect(text).not.toContain(root);
    expect(paths.join()).not.toContain('\0');
    expect(list.files.map(([name]) => name).filter((name) => name.endsWith('.css'))).toHaveLength(
      2,
    );
  });

  it("does not take Vite's own helper, which every story needs, for a story file", async () => {
    const { list } = await listOf(withDefine);
    const isHelper = (name: string) => name.includes('preload-helper');
    const edited = {
      ...list,
      modules: list.modules.map(([name, hash, imports]): SourceModules['modules'][number] => [
        name,
        isHelper(name) ? 'edited' : hash,
        imports,
      ]),
    };
    const { shared, storyFiles } = compareModules(list, edited);

    expect(shared?.importPath.at(-1)).toMatch(/preload-helper/);
    expect(storyFiles).toEqual([card, form]);
  });
});

describe('the Storybook preset, compared with an earlier build', () => {
  it('finds no change in a second build, nor in one with another build number', async () => {
    const found = await after(() => {
      vi.stubEnv('STORYBOOK_BUILD_ID', '2');
    });

    expect(found).toEqual(nothing);
  });

  it.each<[string, string, string]>([
    ['an image', 'ui/src/card.png', card],
    ['a file a URL names', 'ui/src/form.bin', form],
    ['a stylesheet', 'ui/src/form.css', form],
  ])('finds the stories of %s', async (_name, file, story) => {
    const found = await after(() => {
      files[file] = file.endsWith('.css') ? 'form { color: blue }' : large('edited');
    });

    expect(found).toEqual({ ...nothing, affected: [story] });
  });

  it('finds a font of the preview through its stylesheet', async () => {
    const found = await after(() => {
      files['ui/.storybook/f.woff2'] = large('edited');
    });

    expect(found).toMatchObject({ shared: 'ui/.storybook/fonts.css', parts: [] });
  });
});

describe('the Storybook preset and what Vite replaces after the modules', () => {
  it('says that a value the code reads differs, and never what it is', async () => {
    const found = await after(
      () => {
        vi.stubEnv('VITE_TITLE', 'B');
      },
      { define: { API_URL: '"secret"', UNUSED_KEY: '"b"' } },
    );

    expect(found.parts).toEqual(['define:API_URL', 'env:VITE_TITLE']);
    expect((await listOf({ define: { API_URL: '"secret"' } })).text).not.toContain('secret');
  });

  it('counts the whole environment once some code reads it as a whole', async () => {
    files[form] = 'console.log(import.meta.env);';
    const found = await after(() => {
      vi.stubEnv('STORYBOOK_BUILD_ID', '2');
    });

    expect(found.parts).toEqual(['env:STORYBOOK_BUILD_ID']);
  });

  it('leaves out the environment that Storybook defines as one value', async () => {
    const define = (id: string) => ({
      define: {
        API_URL: '"a"',
        'import.meta.env.STORYBOOK_BUILD_ID': id,
        'import.meta.env': JSON.stringify({ STORYBOOK_BUILD_ID: id }),
      },
    });
    const [first, second] = [await listOf(define('1')), await listOf(define('2'))];

    expect(second.list.parts).toEqual(first.list.parts);
  });
});

/** A plugin whose `setting` decides what it writes, as one with a config file of its own. */
const late = {
  // As UnoCSS and StyleX do: the stylesheet is filled in when everything else is done.
  styles: (setting: string): Plugin => ({
    name: 'late-styles',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue;
        file.source = String(file.source).replaceAll('later', setting);
      }
    },
  }),
  script: (setting: string): Plugin => ({
    name: 'late-script',
    renderChunk: (code) => code.replaceAll('LATER', setting),
  }),
  transform: (setting: string): Plugin => ({
    name: 'late-transform',
    transform: (code, id) => (id.endsWith('.css') ? code.replaceAll('later', setting) : null),
  }),
  // As one that makes images smaller.
  image: (setting: string): Plugin => ({
    name: 'late-image',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.fileName.endsWith('.png') && file.type === 'asset') file.source = large(setting);
      }
    },
  }),
  sprite: (setting: string): Plugin => ({
    name: 'late-sprite',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sprite.svg', source: setting });
    },
  }),
};

describe('the Storybook preset and what a plugin changes after the modules', () => {
  beforeEach(() => {
    files['ui/src/form.css'] = 'form { color: later }';
    files[card] = "import card from './card.png'; console.log(card, 'LATER', './sprite.svg');";
  });

  const ofPlugin = (plugin: keyof typeof late, edit: () => void = () => undefined) => {
    const [first, second] = [late[plugin]('red'), late[plugin]('blue')];
    return after(edit, { ...withDefine, late: [second] }, { ...withDefine, late: [first] });
  };

  it.each([
    ['styles', form],
    ['transform', form],
    ['script', card],
    ['image', card],
  ] as const)('finds the stories of what the %s plugin wrote', async (plugin, story) => {
    expect(await ofPlugin(plugin)).toEqual({ ...nothing, affected: [story] });
  });

  it('finds it beside a change of another story', async () => {
    const found = await ofPlugin('styles', () => {
      files[card] = 'console.log(1);';
    });
    expect(found).toEqual({ ...nothing, affected: [card, form] });
  });

  it('finds it in a stylesheet of the preview, which is for every story', async () => {
    files['ui/.storybook/fonts.css'] = 'body { color: later }';
    expect((await ofPlugin('styles')).shared).toMatch(/^assets\/iframe-.*\.css$/);
  });

  it('counts a file that a plugin adds for every story', async () => {
    expect(await ofPlugin('sprite')).toEqual({ ...nothing, parts: ['static:sprite.svg'] });
  });
});

describe('the Storybook preset with one stylesheet for all stories', () => {
  it('counts every rule in it for every story', async () => {
    const config = { ...withDefine, build: { cssCodeSplit: false } };
    const edit = () => {
      files['ui/src/form.css'] = 'form, .card { color: blue }';
    };

    expect(await after(() => undefined, config, config)).toEqual(nothing);
    expect((await after(edit, config, config)).shared).toMatch(/\.css$/);
  });
});

describe('the Storybook preset on another build', () => {
  it('says why there is no list', async () => {
    files['ui/app.js'] = 'console.log(1);';
    await expect(listOf()).rejects.toThrow(
      'the @targus/cli addon has no list: the build has no module storybook-stories.js',
    );
  });
});
