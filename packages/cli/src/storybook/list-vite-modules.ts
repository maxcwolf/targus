import { createHash } from 'node:crypto';
import path from 'node:path';

import { TargusError, type SourceModules } from '@targus/core';

/** The file the preset writes into a built Storybook; it is not part of what is shown. */
export const modulesFileName = 'targus-modules.json';

/** What the plugin knows of the bundler, as Rolldown and Rollup both have it. */
export interface BundledModules {
  readonly ids: readonly string[];
  readonly infoOf: (id: string) => {
    /** Null for an external module, which the browser loads from its address. */
    readonly code: string | null;
    readonly imports: readonly string[];
    readonly dynamicImports: readonly string[];
  };
  /** The styles Vite takes out of their modules, by module id. */
  readonly styles: ReadonlyMap<string, string>;
  /** The content of the file that a reference id in the module `id` stands for; null if unknown. */
  readonly emitted: (reference: string, id: string) => string | Uint8Array | null;
}

/** What replaces text in the code after the plugin has seen it, so that no module shows it. */
export interface Replacements {
  readonly define: Readonly<Record<string, unknown>>;
  readonly env: Readonly<Record<string, unknown>>;
}

/** Two different texts have the same hash by chance once in 2^64 pairs. */
export const shortHash = (content: string | Uint8Array): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 16);

/**
 * A module's place relative to the working directory, as Storybook writes `importPath`, or the name
 * of a virtual module without the NUL that plugins put before it.
 */
export function relativeId(id: string, cwd = process.cwd()): string {
  return path.isAbsolute(id)
    ? path.relative(cwd, id).split(path.sep).join('/')
    : id.replace(/^\0/, '');
}

// Vite writes `__VITE_ASSET__<id>__`, and Rollup or Rolldown a property of `import.meta`, where the
// address of a file goes; the id says nothing about the file.
const fileReferences = [
  /__VITE_ASSET__([\w$]+)__/g,
  /import\.meta\.ROLL(?:DOWN|UP)_FILE_URL_(?:OBJ_)?([\w$-]+)/g,
];

/** A module's code with the content of the files it uses, and without the folder it was built in. */
function contentOf(id: string, code: string, bundle: BundledModules): string {
  const cwd = process.cwd();
  const withFiles = fileReferences.reduce(
    (text, pattern) =>
      text.replace(pattern, (_match, reference: string) => {
        const content = bundle.emitted(reference, id);
        if (content !== null) return shortHash(content);
        throw new TargusError('internal', `${relativeId(id)} uses a file that is not in the build`);
      }),
    code + (bundle.styles.get(id) ?? ''),
  );
  const portable = withFiles.split(cwd).join('');
  // Storybook names the preview's import after a number it makes from the absolute path.
  return id.includes('project-annotations')
    ? portable.replace(/([A-Za-z])_\d+\b/g, '$1')
    : portable;
}

const environment = 'import.meta.env';

/**
 * The replacements that some module can see, as hashes, since a value may be a secret. A key that no
 * code names is left out: a build number in the environment must not make every story differ. When
 * code reads the environment as a whole, any key of it may be read. Storybook defines that whole
 * environment too, beside each of its keys.
 */
function seenReplacements(codes: readonly string[], { define, env }: Replacements) {
  const readsAll = codes.some((code) => /import\.meta\.env(?!\.\w)/.test(code));
  const isSeen = (key: string): boolean => {
    if (key === environment) return readsAll;
    if (readsAll && key.startsWith(`${environment}.`)) return true;
    const name = key.split('.').at(-1) ?? key;
    return codes.some((code) => code.includes(name));
  };
  const seen: Record<string, string> = {};
  for (const [key, value] of Object.entries(define)) {
    if (isSeen(key)) seen[`define:${key}`] = shortHash(JSON.stringify([value]));
  }
  for (const [key, value] of Object.entries(env)) {
    if (isSeen(`${environment}.${key}`)) seen[`env:${key}`] = shortHash(JSON.stringify([value]));
  }
  return seen;
}

function requireModule(ids: readonly string[], ending: string): string {
  const found = ids.find((id) => id.endsWith(ending));
  if (found !== undefined) return found;
  throw new TargusError('internal', `the build has no module ${ending}`);
}

/**
 * What a module needs. The story index imports each story file dynamically; what it imports
 * statically is Vite's own help for that, which every story needs, so it counts as the entry's.
 */
function importsOf(
  id: string,
  { entry, storyIndex }: { readonly entry: string; readonly storyIndex: string },
  infoOf: BundledModules['infoOf'],
): string[] {
  const { imports, dynamicImports } = infoOf(id);
  if (id === storyIndex) return [...dynamicImports];
  return [...imports, ...dynamicImports, ...(id === entry ? infoOf(storyIndex).imports : [])];
}

/** The place of each module in the list, by id. */
export const positionsOf = (ids: readonly string[]): ReadonlyMap<string, number> =>
  new Map([...ids].sort().map((id, position) => [id, position]));

/** The list of the modules of a Storybook that Vite built (ADR 0064). */
export function listViteModules(
  bundle: BundledModules,
  replacements: Replacements,
  parts: Readonly<Record<string, string>>,
): SourceModules {
  const ids = [...bundle.ids].sort();
  const positions = positionsOf(ids);
  const positionOf = (id: string) => positions.get(id) ?? null;
  const entry = requireModule(ids, 'iframe.html');
  const storyIndex = requireModule(ids, 'storybook-stories.js');
  const codes: string[] = [];
  const modules = ids.map((id): SourceModules['modules'][number] => {
    const { code } = bundle.infoOf(id);
    codes.push(code ?? '');
    return [
      relativeId(id),
      shortHash(contentOf(id, code ?? `external ${id}`, bundle)),
      importsOf(id, { entry, storyIndex }, bundle.infoOf).map(positionOf),
    ];
  });
  return {
    version: 1,
    entry: ids.indexOf(entry),
    storyIndex: [ids.indexOf(storyIndex)],
    modules,
    files: [],
    parts: { ...parts, ...seenReplacements(codes, replacements) },
    skippedStories: [],
  };
}
