import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { MetroGraph, MetroModule, SerializerOptions } from './metro-types.ts';

/** What `SourceModules` of @targus/core reads, which this package does not depend on. */
export interface ModuleList {
  readonly version: 1;
  readonly entry: number;
  readonly storyIndex: readonly number[];
  readonly modules: readonly (readonly [
    path: string,
    hash: string,
    imports: readonly (number | null)[],
  ])[];
  readonly parts: Readonly<Record<string, string>>;
}

/** Two different texts have the same hash by chance once in 2^64 pairs. */
export const shortHash = (content: string | Uint8Array): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 16);

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const importsOf = (module: MetroModule): (string | null)[] =>
  [...module.dependencies.values()].map(({ absolutePath }) => absolutePath ?? null);

/**
 * The modules that import the story files: the `require.context` ones that Storybook's generated
 * `storybook.requires` uses. Empty for a bundle without a Storybook.
 */
function storyIndexPaths(graph: MetroGraph): string[] {
  const requires = [...graph.dependencies.values()].filter((module) =>
    /[\\/]storybook\.requires\.[jt]sx?$/.test(module.path),
  );
  return requires.flatMap((module) =>
    importsOf(module).flatMap((name) => (name?.includes('?ctx=') === true ? [name] : [])),
  );
}

/** The compiled code of a module's outputs; null when it has none, as an unknown kind of module. */
function compiledCode(module: MetroModule): string | null {
  const codes = module.output.flatMap(({ data }) =>
    typeof data === 'object' && data !== null && 'code' in data && typeof data.code === 'string'
      ? [data.code]
      : [],
  );
  return codes.length === 0 ? null : codes.join('\n');
}

/**
 * The files of an image: `icon.png` with its `icon@2x.png` and `icon@3x.ios.png`. Metro compiles
 * and caches the module from the first alone, so a change in another leaves the code as it was.
 */
function assetFiles(assetPath: string): string {
  const { dir, name, ext } = path.parse(assetPath);
  const base = name.replace(/\.(ios|android|native)$/, '').replace(/@[\d.]+x$/, '');
  const isVariant = (file: string) =>
    file.startsWith(base) &&
    file.endsWith(ext) &&
    /^(@[\d.]+x)?(\.[a-z]+)?$/.test(file.slice(base.length, -ext.length));
  const files = readdirSync(dir).filter(isVariant).sort(byText);
  return files.map((file) => `${file}:${shortHash(readFileSync(path.join(dir, file)))}`).join('\n');
}

/** A module's code without the folder it was built in, plus the files of an image. */
function contentOf(module: MetroModule, roots: readonly string[]): string {
  const code = compiledCode(module) ?? module.getSource().toString('latin1');
  const portable = roots.reduce((text, root) => text.split(root).join(''), code);
  const isAsset = module.output.some(({ type }) => type === 'js/module/asset');
  return isAsset ? `${portable}\n${assetFiles(module.path)}` : portable;
}

/**
 * Every module of a bundle with a Storybook in it, or null for any other bundle. Paths are relative
 * to the working directory, as Storybook writes a story's `importPath`.
 */
export function listModules(
  preModules: readonly MetroModule[],
  graph: MetroGraph,
  { projectRoot, serverRoot }: SerializerOptions,
): ModuleList | null {
  const storyIndex = storyIndexPaths(graph);
  if (storyIndex.length === 0) return null;
  const roots = [projectRoot, serverRoot ?? projectRoot];
  const paths = [...graph.dependencies.keys()].sort(byText);
  const positions = new Map(paths.map((name, position) => [name, position]));
  const positionOf = (name: string): number => {
    const position = positions.get(name);
    if (position === undefined) throw new Error(`${name} is imported but not in the bundle`);
    return position;
  };
  const relative = (file: string) => path.relative(process.cwd(), file).split(path.sep).join('/');
  const [entry = ''] = graph.entryPoints;
  return {
    version: 1,
    entry: positionOf(entry),
    storyIndex: [...new Set(storyIndex)].map(positionOf),
    modules: [...graph.dependencies.values()]
      .sort((a, b) => byText(a.path, b.path))
      .map((module) => [
        relative(module.path),
        shortHash(contentOf(module, roots)),
        importsOf(module).map((name) => (name === null ? null : positionOf(name))),
      ]),
    parts: {
      preludes: shortHash(preModules.map((module) => contentOf(module, roots)).join('\n')),
    },
  };
}
