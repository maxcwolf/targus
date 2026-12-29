import type { SourceModules } from '@targus/core';
import type { Rolldown } from 'vite';

import { shortHash } from './list-vite-modules.ts';

// The files Vite wrote, so that a change a plugin makes after the last module is compiled is not
// missed (ADR 0064). Only what went into each is known here. The CLI adds what came out, which it
// reads from the disk, after every plugin has run.

/** A file: its name, a hash of what went into it, and the positions of the modules it is for. */
export type WrittenFile = readonly [name: string, source: string, modules: readonly number[]];

/** An image, a font or another file that modules name, as it was before the last plugins ran. */
export interface UsedAsset {
  readonly content: string | Uint8Array;
  readonly ids: readonly string[];
}

type Positions = ReadonlyMap<string, number>;

const placesOf = (ids: Iterable<string>, positions: Positions): number[] =>
  [...new Set(ids)].flatMap((id) => positions.get(id) ?? []).sort((a, b) => a - b);

/** The modules in a chunk and the one it stands for. Some of Vite's own are in no list. */
const idsOf = (chunk: Rolldown.OutputChunk): string[] => [
  ...Object.keys(chunk.modules),
  ...(chunk.facadeModuleId === null ? [] : [chunk.facadeModuleId]),
];

/**
 * What Vite makes a script of: its modules as they are after unused code is dropped, and the names by
 * which it and the scripts it loads export things, which are made up anew when another is added.
 */
function sourceOfScript(chunk: Rolldown.OutputChunk, bundle: Rolldown.OutputBundle): string {
  const exportsOf = (name: string) => {
    const file = bundle[name];
    return file?.type === 'chunk' ? file.exports : [];
  };
  const codes = Object.values(chunk.modules).map(({ code }) => code ?? '');
  const used = [...chunk.imports, ...chunk.dynamicImports].map(exportsOf);
  return JSON.stringify([codes, chunk.exports, used]).split(process.cwd()).join('');
}

/**
 * The scripts, the stylesheets and the files that modules name. A stylesheet that no script loads, as
 * the only one of a build without `cssCodeSplit`, is in the page itself, so every story has it: it
 * goes with the entry. A file that a plugin only adds, such as a sprite, is not among them, since a
 * story may load it by an address that no module shows.
 */
export function listWrittenFiles(
  { bundle, assets }: { bundle: Rolldown.OutputBundle; assets: ReadonlyMap<string, UsedAsset> },
  { modules, entry }: SourceModules,
  positions: Positions,
): WrittenFile[] {
  const file = (name: string, ids: Iterable<string>, source: (within: number[]) => unknown) => {
    const found = placesOf(ids, positions);
    const within = found.length === 0 ? [entry] : found;
    return [name, shortHash(JSON.stringify(source(within))), within] as const;
  };
  const written = Object.values(bundle);
  const chunks = written.filter((output) => output.type === 'chunk');
  const pathsOf = (within: number[]) => within.map((position) => modules[position]?.[0]);
  const hashesOf = (within: number[]) => within.map((position) => modules[position]?.[1]);
  const styles = written.filter(
    ({ type, fileName }) => type === 'asset' && fileName.endsWith('.css') && !assets.has(fileName),
  );
  return [
    ...chunks.map((chunk) =>
      file(chunk.fileName, idsOf(chunk), (within) => {
        return [pathsOf(within), hashesOf(within), sourceOfScript(chunk, bundle)];
      }),
    ),
    ...styles.map(({ fileName }) => {
      const users = chunks.filter((chunk) => chunk.viteMetadata?.importedCss.has(fileName));
      return file(fileName, users.flatMap(idsOf), (within) => ['styles', pathsOf(within)]);
    }),
    ...[...assets].map(([name, { content, ids }]) => file(name, ids, () => shortHash(content))),
  ];
}
