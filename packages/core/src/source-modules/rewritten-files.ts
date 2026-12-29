import type { BundledFile, SourceModules } from '../contracts/source-modules.ts';

// A plugin of the bundler may change a file after the last module is compiled, as one that fills in
// a stylesheet at the end does. No module shows it, so the files themselves are compared too.

export interface RewrittenFile {
  readonly name: string;
  /** Of the modules in it. */
  readonly positions: readonly number[];
  /** Filled in by the comparison: the story files that load it. */
  readonly storyFiles: string[];
}

/** What came out for each thing that went in: two files may be made of the same. */
function contentsBySource(files: readonly BundledFile[]): ReadonlyMap<string, ReadonlySet<string>> {
  const contents = new Map<string, Set<string>>();
  for (const [, source, content] of files) {
    contents.set(source, (contents.get(source) ?? new Set()).add(content));
  }
  return contents;
}

/**
 * The files into which the same went as in the baseline, and of which something else came out. When
 * the code is the same altogether, that goes for a file the baseline does not have as well.
 */
export function rewrittenFiles(
  base: SourceModules,
  current: SourceModules,
  sameCode: boolean,
): RewrittenFile[] {
  const before = contentsBySource(base.files);
  const differs = ([, source, content]: BundledFile): boolean => {
    const contents = before.get(source);
    return contents === undefined ? sameCode : !contents.has(content);
  };
  return current.files
    .filter(differs)
    .map(([name, , , positions]) => ({ name, positions, storyFiles: [] }));
}

/** A file that the baseline had and is gone. Nothing says which stories loaded it. */
export function lostFile(base: SourceModules, current: SourceModules): string | null {
  const after = contentsBySource(current.files);
  return base.files.find(([, source]) => !after.has(source))?.[0] ?? null;
}
