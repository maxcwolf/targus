import type { FindBaselineRequest, SourceModules } from '@targus/core';

import type { BaselineBuild } from './plan.ts';

/** Each module's code and the paths it imports. */
export type FakeModules = Readonly<Record<string, readonly [code: string, ...imports: string[]]>>;

/** Test-only: two story files that share `Card`, and `theme`, which the preview loads. */
export const fakeApp: FakeModules = {
  'index.ts': ['entry', '.rnstorybook/index.ts'],
  '.rnstorybook/index.ts': ['requires', '.rnstorybook/preview.tsx', 'stories'],
  '.rnstorybook/preview.tsx': ['preview', 'src/theme.ts'],
  'src/theme.ts': ['theme'],
  stories: ['index', 'src/Card.stories.tsx', 'src/Text.stories.tsx'],
  'src/Card.stories.tsx': ['card stories', 'src/Card.tsx'],
  'src/Card.tsx': ['card', 'src/theme.ts'],
  'src/Text.stories.tsx': ['text stories', 'src/theme.ts'],
};

/** Test-only: the list a bundler writes for `modules`, which start at the first one. */
export function fakeModules(
  modules: FakeModules = fakeApp,
  parts: Readonly<Record<string, string>> = {},
  skippedStories: string[] = [],
): SourceModules {
  const paths = Object.keys(modules);
  return {
    version: 1,
    entry: 0,
    storyIndex: [paths.indexOf('stories')],
    modules: Object.entries(modules).map(([path, [code, ...imports]]) => [
      path,
      code,
      imports.map((name) => paths.indexOf(name)),
    ]),
    files: [],
    parts,
    skippedStories,
  };
}

/** Test-only: the stories of `fakeApp`, as the app lists them. */
export const fakeIndex = [
  { id: 'card--one', title: 'Card', name: 'One', importPath: './src/Card.stories.tsx' },
  { id: 'card--two', title: 'Card', name: 'Two', importPath: './src/Card.stories.tsx' },
  { id: 'text--one', title: 'Text', name: 'One', importPath: './src/Text.stories.tsx' },
];

/** Test-only: a baseline that shows every story of `fakeIndex`, except those named. */
export function fakeBaseline(
  waiting: readonly string[] = [],
  overrides: Partial<BaselineBuild> = {},
): BaselineBuild {
  return {
    id: 'build-41',
    number: 41,
    sha: 'd'.repeat(40),
    device: 'iPhone 17',
    runtime: 'iOS 26.0',
    hasModules: true,
    partial: false,
    stories: fakeIndex.map(({ id }) => ({
      storyId: id,
      variant: 'default',
      carriesOver: !waiting.includes(id),
    })),
    ...overrides,
  };
}

/** Test-only: where a pull request's build goes. */
export const fakePlace: FindBaselineRequest = {
  ...{ platform: 'ios', target: '', branch: 'feature/x', prNumber: 3 },
  ...{ mergeBaseSha: 'd'.repeat(40), ancestors: [], olderAncestors: [] },
};
