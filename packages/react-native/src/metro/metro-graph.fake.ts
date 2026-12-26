import path from 'node:path';

import type { MetroGraph, MetroModule } from './metro-types.ts';

/** Each file's compiled code and the files it imports; `null` is one that did not resolve. */
export type FakeFiles = Readonly<
  Record<string, readonly [code: string, ...imports: (string | null)[]]>
>;

export const storyContext = 'src?ctx=1234';

/** Test-only: a small app whose stories are `Button` and `Card`. */
export const storybookApp: FakeFiles = {
  'index.ts': ['start()', '.rnstorybook/storybook.requires.ts'],
  '.rnstorybook/storybook.requires.ts': ['stories()', '.rnstorybook/preview.tsx', storyContext],
  '.rnstorybook/preview.tsx': ['preview()'],
  [storyContext]: ['context()', 'src/Button.stories.tsx', 'src/Card.stories.tsx'],
  'src/Button.stories.tsx': ['button()', null],
  'src/Card.stories.tsx': ['card()'],
};

export function fakeModule(
  file: string,
  code: string,
  imports: readonly (string | null)[] = [],
  type = 'js/module',
): MetroModule {
  return {
    path: file,
    dependencies: new Map(
      imports.map((name, i) => [String(i), name === null ? {} : { absolutePath: name }]),
    ),
    inverseDependencies: new Set(),
    getSource: () => Buffer.from(`source of ${file}`),
    output: [{ type, data: { code } }],
  };
}

/** Test-only: the graph Metro makes of `files`, which are in `root`; the first one is the entry. */
export function fakeGraph(root: string, files: FakeFiles): MetroGraph {
  const at = (name: string) => path.join(root, name);
  const [entry = ''] = Object.keys(files);
  return {
    entryPoints: new Set([at(entry)]),
    dependencies: new Map(
      Object.entries(files).map(([name, [code, ...imports]]) => [
        at(name),
        fakeModule(
          at(name),
          code,
          imports.map((other) => (other === null ? null : at(other))),
        ),
      ]),
    ),
  };
}
