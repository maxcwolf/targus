import { describe, expect, it } from 'vitest';

import { compareModules } from './compare-modules.ts';
import { sourceModules, type FakeFiles, type FakeModules } from './source-modules.fake.ts';

/**
 * An app that shows its own screens or Storybook. `Card` is used by one story file, `Button` by two
 * and the theme by the preview; nothing imports `polyfills`, which runs before the entry.
 */
const app: FakeModules = {
  'index.ts': ['1', 'App.tsx', '.rnstorybook/index.ts'],
  'App.tsx': ['1', 'src/Header.tsx'],
  'src/Header.tsx': ['1'],
  '.rnstorybook/index.ts': ['1', '.rnstorybook/preview.tsx', 'stories'],
  '.rnstorybook/preview.tsx': ['1', 'src/theme.ts'],
  'src/theme.ts': ['1'],
  stories: ['1', 'src/Card.stories.tsx', 'src/Form.stories.tsx'],
  'src/Card.stories.tsx': ['1', 'src/Card.tsx'],
  'src/Form.stories.tsx': ['1', 'src/Button.tsx', 'src/optional.ts', null],
  'src/Card.tsx': ['1', 'src/Button.tsx'],
  'src/Button.tsx': ['1', 'src/theme.ts'],
  'src/optional.ts': ['1'],
  'polyfills.js': ['1'],
};

const without = (path: string, modules: FakeModules = app): FakeModules =>
  Object.fromEntries(Object.entries(modules).filter(([name]) => name !== path));

function compare(changes: FakeModules, base: FakeModules = app) {
  return compareModules(sourceModules(base), sourceModules({ ...base, ...changes }));
}

/** An edit, and the story files that then differ. */
const edits: readonly [string, FakeModules, string[]][] = [
  ['a story file', { 'src/Form.stories.tsx': ['2', 'src/Button.tsx'] }, ['src/Form.stories.tsx']],
  ['a component', { 'src/Card.tsx': ['2', 'src/Button.tsx'] }, ['src/Card.stories.tsx']],
  [
    'a component used by both',
    { 'src/Button.tsx': ['2', 'src/theme.ts'] },
    ['src/Card.stories.tsx', 'src/Form.stories.tsx'],
  ],
  [
    'an import that resolves to another file',
    { 'src/Card.tsx': ['1', 'src/Button.ios.tsx'], 'src/Button.ios.tsx': ['1'] },
    ['src/Card.stories.tsx'],
  ],
  [
    'imports in another order',
    { 'src/Form.stories.tsx': ['1', 'src/optional.ts', 'src/Button.tsx', null] },
    ['src/Form.stories.tsx'],
  ],
  [
    'an optional import that is found now',
    { 'src/Form.stories.tsx': ['1', 'src/Button.tsx', 'src/optional.ts', 'src/theme.ts'] },
    ['src/Form.stories.tsx'],
  ],
];

describe('compareModules', () => {
  it('finds nothing in the same bundle', () => {
    expect(compare({})).toEqual({
      parts: [],
      shared: null,
      changed: [],
      storyFiles: ['src/Card.stories.tsx', 'src/Form.stories.tsx'],
      affected: new Set(),
      sameStoryFiles: true,
    });
  });

  it.each(edits)('captures the stories that reach %s', (_name, changes, expected) => {
    const { affected, shared } = compare(changes);

    expect([...affected].sort()).toEqual(expected);
    expect(shared).toBeNull();
  });

  it('names each changed module with the story files that reach it', () => {
    const { changed } = compare({
      'src/Button.tsx': ['2', 'src/theme.ts'],
      'src/Card.tsx': ['2', 'src/Button.tsx'],
    });

    expect(changed).toEqual([
      { path: 'src/Card.tsx', storyFiles: ['src/Card.stories.tsx'] },
      { path: 'src/Button.tsx', storyFiles: ['src/Card.stories.tsx', 'src/Form.stories.tsx'] },
    ]);
  });

  it('follows a renamed module through its importer, and survives a cycle', () => {
    const base: FakeModules = {
      ...app,
      'src/Button.tsx': ['1', 'src/theme.ts', 'src/Card.tsx'],
    };
    const renamed: FakeModules = {
      ...without('src/optional.ts', base),
      'src/other.ts': ['1'],
      'src/Form.stories.tsx': ['1', 'src/Button.tsx', 'src/other.ts', null],
    };

    const { affected } = compareModules(sourceModules(base), sourceModules(renamed));

    expect([...affected]).toEqual(['src/Form.stories.tsx']);
    expect([...compare({ 'src/Card.tsx': ['2', 'src/Button.tsx'] }, base).affected]).toHaveLength(
      2,
    );
  });
});

describe('compareModules on story files', () => {
  it('captures a new story file and says that the set differs', () => {
    const { affected, sameStoryFiles, shared } = compare({
      stories: ['2', 'src/Card.stories.tsx', 'src/Form.stories.tsx', 'src/New.stories.tsx'],
      'src/New.stories.tsx': ['1', 'src/Button.tsx'],
    });

    expect([...affected]).toEqual(['src/New.stories.tsx']);
    expect({ sameStoryFiles, shared }).toEqual({ sameStoryFiles: false, shared: null });
  });

  it('says that the set differs when a story file is gone', () => {
    const { affected, sameStoryFiles, shared } = compareModules(
      sourceModules(app),
      sourceModules({
        ...without('src/Card.stories.tsx', without('src/Card.tsx')),
        stories: ['2', 'src/Form.stories.tsx'],
      }),
    );

    expect({ size: affected.size, sameStoryFiles, shared }).toEqual({
      size: 0,
      sameStoryFiles: false,
      shared: null,
    });
  });

  it('captures a story file that imports another one with it', () => {
    const base: FakeModules = { ...app, 'src/Form.stories.tsx': ['1', 'src/Card.stories.tsx'] };

    const { affected } = compare({ 'src/Card.stories.tsx': ['2', 'src/Card.tsx'] }, base);

    expect([...affected].sort()).toEqual(['src/Card.stories.tsx', 'src/Form.stories.tsx']);
  });
});

describe('compareModules on what every story loads', () => {
  it('names the shortest way to a module the preview uses', () => {
    expect(compare({ 'src/theme.ts': ['2'] }).shared).toEqual({
      importPath: ['index.ts', '.rnstorybook/index.ts', '.rnstorybook/preview.tsx', 'src/theme.ts'],
      throughApp: false,
      rewritten: false,
    });
  });

  it('says when it is the app itself that uses the module', () => {
    expect(compare({ 'src/Header.tsx': ['2'] }).shared).toEqual({
      importPath: ['index.ts', 'App.tsx', 'src/Header.tsx'],
      throughApp: true,
      rewritten: false,
    });
    expect(compare({ 'index.ts': ['2'] }).shared?.throughApp).toBe(false);
  });

  it('counts a module that runs before the entry, changed or gone', () => {
    const gone = compareModules(sourceModules(app), sourceModules(without('polyfills.js')));

    expect(compare({ 'polyfills.js': ['2'] }).shared?.importPath).toEqual(['polyfills.js']);
    expect(gone.shared).toMatchObject({ importPath: ['polyfills.js'], throughApp: false });
    expect(gone.changed).toEqual([]);
  });

  it('lists the parts that differ, those of one side only too', () => {
    const base = sourceModules(app, { browser: 'chromium 141', same: 'x', old: 'a' });
    const current = sourceModules(app, { browser: 'chromium 142', same: 'x', new: 'b' });

    expect(compareModules(base, current).parts).toEqual([
      { name: 'browser', before: 'chromium 141', after: 'chromium 142' },
      { name: 'new', before: null, after: 'b' },
      { name: 'old', before: 'a', after: null },
    ]);
  });
});

const card = 'src/Card.stories.tsx';
const files: FakeFiles = {
  'entry.js': ['entry', '1', 'index.ts', '.rnstorybook/preview.tsx'],
  'card.js': ['card', '1', card, 'src/Card.tsx'],
  'card.css': ['card styles', '1', card, 'src/Card.tsx'],
};

/** The comparison of `app` with `changes`, where the bundler wrote `after` in place of `before`. */
function compareFiles(after: FakeFiles, changes: FakeModules = {}, before = files) {
  const current = sourceModules({ ...app, ...changes }, {}, after);
  const { shared, affected, changed } = compareModules(sourceModules(app, {}, before), current);
  return { shared, affected: [...affected], changed };
}

const nothing = { shared: null, affected: [], changed: [] };

describe('compareModules on the files of the bundle', () => {
  it('finds nothing in the same files, whatever they are called', () => {
    const { 'card.js': script, ...rest } = files;
    expect(compareFiles({ ...rest, 'card-2.js': script ?? ['', ''] })).toEqual(nothing);
  });

  it('captures the stories of a file that differs though the code in it does not', () => {
    const filled = { 'card.css': ['card styles', '2', card, 'src/Card.tsx'] } as const;

    expect(compareFiles({ ...files, ...filled })).toEqual({
      shared: null,
      affected: [card],
      changed: [{ path: 'card.css', storyFiles: [card] }],
    });
  });

  it('captures everything when every story loads that file, though a component changed too', () => {
    const filled = { 'entry.js': ['entry', '2', 'index.ts', '.rnstorybook/preview.tsx'] } as const;
    const { shared } = compareFiles(
      { ...files, ...filled, 'card.js': ['card, edited', '2', card, 'src/Card.tsx'] },
      { 'src/Card.tsx': ['2', 'src/Button.tsx'] },
    );

    expect(shared).toEqual({
      importPath: ['index.ts', 'entry.js'],
      throughApp: false,
      rewritten: true,
    });
  });

  it('lets a changed module account for its files, and for the stories that share one', () => {
    const together = [card, 'src/Card.tsx', 'src/optional.ts'] as const;
    const { affected, changed } = compareFiles(
      { ...files, 'both.css': ['styles', '2', ...together] },
      { 'src/Card.tsx': ['2', 'src/Button.tsx'] },
      { ...files, 'both.css': ['styles', '1', ...together] },
    );

    expect(affected.sort()).toEqual([card, 'src/Form.stories.tsx']);
    expect(changed).toEqual([{ path: 'src/Card.tsx', storyFiles: [card] }]);
  });

  it('takes files made of something else as explained only when some code differs', () => {
    const regrouped: FakeFiles = { ...files, 'card.js': ['card, regrouped', '1', card] };
    const { 'card.css': styles, ...withoutStyles } = files;

    expect(compareFiles(regrouped).affected).toEqual([card]);
    expect(compareFiles(regrouped, { 'src/optional.ts': ['2'] }).affected).toEqual([
      'src/Form.stories.tsx',
    ]);
    expect(styles?.[1]).toBe('1');
    expect(compareFiles(withoutStyles).shared).toEqual({
      importPath: ['card.css'],
      throughApp: false,
      rewritten: true,
    });
  });
});

/** A small generator of the same numbers for the same seed (mulberry32). */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

const storyFiles = ['a.stories', 'b.stories', 'c.stories'];
const names = ['entry', 'stories', ...storyFiles, ...'p q r s t u v w x y z'.split(' ')];

function randomModules(pick: (below: number) => number): FakeModules {
  const others = names.slice(2);
  const imports = () => Array.from({ length: pick(3) }, () => others[pick(others.length)] ?? null);
  return {
    ...Object.fromEntries(others.map((name) => [name, ['1', ...imports()] as const])),
    entry: ['1', 'stories', ...imports()],
    stories: ['1', ...storyFiles],
  };
}

/** The same modules with some of them edited, unhooked from their imports or deleted. */
function edited(modules: FakeModules, pick: (below: number) => number): FakeModules {
  const next: Record<string, FakeModules[string]> = { ...modules };
  for (let edits = 1 + pick(3); edits > 0; edits -= 1) {
    const name = names[5 + pick(names.length - 5)] ?? '';
    const [, ...imports] = next[name] ?? [''];
    next[name] = pick(2) === 0 ? ['2', ...imports] : ['1', ...imports.slice(1)];
  }
  return next;
}

/** Everything a story file loads, in words: the reference the comparison is checked against. */
function everythingOf(file: string, modules: FakeModules): string {
  const seen = new Set<string>();
  const visit = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const next of modules[name]?.slice(1) ?? []) if (next !== null) visit(next);
  };
  visit(file);
  return JSON.stringify([...seen].sort().map((name) => [name, modules[name]]));
}

const inOrder = (modules: FakeModules): FakeModules =>
  Object.fromEntries(names.map((name) => [name, modules[name] ?? ['']]));

describe('compareModules on random bundles', () => {
  it('captures every story whose code differs, and no other, unless it captures all', () => {
    const outcomes = Array.from({ length: 400 }, (_, seed) => {
      const pick = random(seed);
      const base = inOrder(randomModules(pick));
      const current = inOrder(edited(base, pick));
      const { affected, shared } = compareModules(sourceModules(base), sourceModules(current));
      const differing = storyFiles.filter(
        (file) => everythingOf(file, base) !== everythingOf(file, current),
      );
      return { seed, all: shared !== null, selected: [...affected].sort(), differing };
    }).filter(({ all }) => !all);

    expect(outcomes.filter((o) => String(o.selected) !== String(o.differing))).toEqual([]);
    expect(outcomes.length).toBeGreaterThan(50);
  });
});
