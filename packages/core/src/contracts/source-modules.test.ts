import { describe, expect, it } from 'vitest';

import { SourceModules } from './source-modules.ts';

const list = {
  version: 1,
  entry: 0,
  storyIndex: [1],
  modules: [
    ['index.ts', 'aa', [1, null]],
    ['stories', 'bb', []],
  ],
  parts: {},
};

describe('SourceModules', () => {
  it('reads a list, without files and skipped stories too', () => {
    expect(SourceModules.parse(list)).toEqual({ ...list, files: [], skippedStories: [] });
  });

  it.each([
    ['another version', { version: 2 }],
    ['no story index', { storyIndex: [] }],
    ['an entry outside the list', { entry: 2 }],
    ['a story index outside the list', { storyIndex: [2] }],
    ['a file of a module outside the list', { files: [['a.js', 'cc', 'dd', [2]]] }],
    ['an import outside the list', { modules: [['index.ts', 'aa', [7]]], storyIndex: [0] }],
  ])('refuses %s', (_name, change) => {
    expect(SourceModules.safeParse({ ...list, ...change }).success).toBe(false);
  });
});
