import { SourceModules } from '../contracts/source-modules.ts';

/** Each module's code and the paths it imports; `null` is an import that did not resolve. */
export type FakeModules = Readonly<
  Record<string, readonly [code: string, ...imports: (string | null)[]]>
>;

/** A file: what went into it, what came out, and the modules in it. */
export type FakeFiles = Readonly<
  Record<string, readonly [source: string, content: string, ...modules: string[]]>
>;

/** Test-only: the list of a bundle that starts at the first module and has one story index. */
export function sourceModules(
  modules: FakeModules,
  parts: Readonly<Record<string, string>> = {},
  files: FakeFiles = {},
): SourceModules {
  const paths = Object.keys(modules);
  const at = (path: string | null) => (path === null ? null : paths.indexOf(path));
  return SourceModules.parse({
    version: 1,
    entry: 0,
    storyIndex: [paths.indexOf('stories')],
    modules: Object.entries(modules).map(([path, [code, ...imports]]) => [
      path,
      code,
      imports.map(at),
    ]),
    files: Object.entries(files).map(([name, [source, content, ...within]]) => [
      name,
      source,
      content,
      within.map(at),
    ]),
    parts,
  });
}
