import { TargusError, type SourceModules } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { createFakeTargusApi, type FakeTargusApiOptions } from '../run/targus-api.fake.ts';
import { onlyChangedSetting, onlyChangedStories, type OnlyChangedInput } from './choose-stories.ts';
import { onlyChangedGuide, packModules, type FoundModules } from './module-list.ts';
import {
  fakeApp,
  fakeBaseline,
  fakeIndex,
  fakeModules,
  fakePlace,
  type FakeModules,
} from './modules.fake.ts';

interface Compared {
  readonly before?: SourceModules;
  readonly after?: SourceModules;
  readonly found?: FoundModules;
  readonly server?: FakeTargusApiOptions;
  readonly input?: Partial<OnlyChangedInput>;
  readonly index?: typeof fakeIndex;
}

/** What `--only-changed` says and does for a bundle `after` whose baseline had `before`. */
async function compare({ before = fakeModules(), after = fakeModules(), ...rest }: Compared) {
  const lines: string[] = [];
  const api = createFakeTargusApi({
    baseline: fakeBaseline(),
    modules: packModules(before),
    ...rest.server,
  });
  const { choose, report } = onlyChangedStories({
    ...{ api, place: fakePlace, isDefaultBranch: false, log: (line) => lines.push(line) },
    ...rest.input,
  });
  const choice = await choose(rest.found ?? { modules: after });
  const leftOut = choice.leaveOut(rest.index ?? fakeIndex);
  return { choice, leftOut, lines, report: report(), api };
}

const edit = (change: FakeModules) => fakeModules({ ...fakeApp, ...change });
const unaffected = (storyId: string) => ({ storyId, reason: 'unaffected' });
const cardEdit = edit({ 'src/Card.tsx': ['card, edited', 'src/theme.ts'] });

describe('onlyChangedStories', () => {
  it('leaves out the stories that do not use a changed file, and says which file it is', async () => {
    const { choice, leftOut, lines, report } = await compare({ after: cardEdit });

    expect(leftOut).toEqual([unaffected('text--one')]);
    expect(choice).toMatchObject({ baselineBuildId: 'build-41', allLeftOut: null });
    expect(lines).toEqual([
      'only-changed: compared with build #41 (ddddddd)',
      '  1 module differs:',
      '    src/Card.tsx  1 story file',
      '  they are used by 1 of 2 story files',
      'only-changed: capturing 2 of 3 stories, 1 not affected',
    ]);
    expect(report).toEqual({
      capturedEverything: null,
      comparedWith: { number: 41, sha: 'd'.repeat(40) },
      changedModules: [{ path: 'src/Card.tsx', storyFiles: ['src/Card.stories.tsx'] }],
      withoutImage: [],
    });
  });

  it('counts the files of an installed package as one, and only the first few rows', async () => {
    const paths = [
      'node_modules/@example/box/a.js',
      'node_modules/@example/box/b.js',
      ...['1', '2', '3', '4', '5', '6'].map((name) => `src/part-${name}.ts`),
    ];
    const parts = Object.fromEntries(paths.map((path) => [path, ['new'] as const]));
    const after = edit({ ...parts, 'src/Card.tsx': ['card', 'src/theme.ts', ...paths] });
    const { lines } = await compare({ after });

    expect(lines.slice(1, 9)).toEqual([
      '  9 modules differ:',
      '    src/Card.tsx                   1 story file',
      '    node_modules/@example/box (2)  1 story file',
      '    src/part-1.ts                  1 story file',
      '    src/part-2.ts                  1 story file',
      '    src/part-3.ts                  1 story file',
      '    and 3 more',
      '  they are used by 1 of 2 story files',
    ]);
  });
});

describe('onlyChangedStories when nothing changed', () => {
  it('leaves out every story, without the story index', async () => {
    const before = fakeModules(fakeApp, {}, ['text--one']);
    const { choice, leftOut, lines } = await compare({
      before,
      server: { baseline: fakeBaseline(['text--one']) },
    });
    const all = [
      unaffected('card--one'),
      unaffected('card--two'),
      { storyId: 'text--one', reason: 'parameter' },
    ];

    expect(choice.allLeftOut).toEqual(all);
    expect(leftOut).toEqual(all);
    expect(lines[0]).toBe('only-changed: nothing that a story uses changed since build #41');
  });

  const { 'src/Text.stories.tsx': text, ...rest } = fakeApp;
  const withoutText = { ...rest, stories: ['index', 'src/Card.stories.tsx'] as const };

  it.each<[string, Compared]>([
    [
      'but it has no accepted image of some stories',
      { server: { baseline: fakeBaseline(['card--two']) } },
    ],
    [
      'but that build is of some stories only',
      { server: { baseline: fakeBaseline([], { partial: true }) } },
    ],
    ['but a story file is gone', { after: fakeModules(withoutText) }],
  ])('needs the story index, and says "%s"', async (why, compared) => {
    expect(text).toBeDefined();
    const { choice, lines, report } = await compare(compared);

    expect(choice.allLeftOut).toBeNull();
    expect(lines[0]).toBe(
      `only-changed: nothing that a story uses changed since build #41, ${why}`,
    );
    expect(report?.capturedEverything).toBeNull();
  });

  it('names the stories it captures only for want of an accepted image', async () => {
    const before = fakeModules(fakeApp, {}, ['text--one']);
    const { lines, report } = await compare({
      before,
      server: { baseline: fakeBaseline(['card--two', 'text--one']) },
    });

    expect(lines.slice(1)).toEqual([
      'only-changed: capturing 1 of 3 stories, 1 not affected, 1 skipped by their parameters',
      '  1 of them only because build #41 has no accepted image of them: card--two',
    ]);
    expect(report?.withoutImage).toEqual(['card--two']);
  });
});

describe('onlyChangedStories and what the baseline shows', () => {
  it('captures a story in every variant when one variant has no accepted image', async () => {
    const { stories } = fakeBaseline();
    const dark = { storyId: 'text--one', variant: 'dark', carriesOver: false };
    const baseline = fakeBaseline([], { stories: [...stories, dark] });
    const { leftOut } = await compare({ server: { baseline } });

    expect(leftOut).toEqual([unaffected('card--one'), unaffected('card--two')]);
  });

  it('captures a story that the baseline does not have, or whose file is unknown', async () => {
    const [first, ...rest] = fakeIndex;
    const index = [
      { id: 'card--new', title: 'Card', name: 'New', importPath: './src/Card.stories.tsx' },
      { id: 'card--one', title: 'Card', name: 'One', importPath: 'virtual:somewhere' },
      ...rest,
    ];
    expect(first?.id).toBe('card--one');
    const { leftOut } = await compare({ index });

    expect(leftOut).toEqual([unaffected('card--two'), unaffected('text--one')]);
  });
});

const longWay = {
  'index.ts': ['entry', '.rnstorybook/index.ts', 'App.tsx'],
  'App.tsx': ['app', 'a.ts'],
  'a.ts': ['a', 'b.ts'],
  'b.ts': ['b', 'c.ts'],
  'c.ts': ['c', 'd.ts'],
  'd.ts': ['d'],
} satisfies FakeModules;

const reasons: [string, Compared][] = [
  [
    'src/theme.ts is loaded by every story (index.ts > .rnstorybook/index.ts > ' +
      '.rnstorybook/preview.tsx > src/theme.ts)',
    { after: edit({ 'src/theme.ts': ['theme, edited'] }) },
  ],
  [
    'd.ts is loaded by every story (index.ts > ... > b.ts > c.ts > d.ts). The app itself is ' +
      `bundled with Storybook, so any change in it counts. See ${onlyChangedGuide}`,
    { before: edit(longWay), after: edit({ ...longWay, 'd.ts': ['d, edited'] }) },
  ],
  [
    'polyfill.js is loaded by every story',
    { after: edit({ 'polyfill.js': ['not imported by anything'] }) },
  ],
  [
    'main.jsbundle is not that of build #41, though the code in it is: something changes it after ' +
      'it is bundled',
    {
      before: { ...fakeModules(), files: [['main.jsbundle', 'made of', 'a', [0]]] },
      after: { ...fakeModules(), files: [['main.jsbundle', 'made of', 'b', [0]]] },
    },
  ],
  [
    'the native app is not the one of build #41 (Info.plist, a, b, and 1 more)',
    {
      after: fakeModules(fakeApp, {
        ...{ 'native:Info.plist': '1', 'native:a': '1', 'native:b': '1', 'native:c': '1' },
        'env:EARLIER': '1',
      }),
    },
  ],
  [
    'static files are not those of build #41 (fonts.css)',
    { before: fakeModules(fakeApp, { 'static:fonts.css': '1' }) },
  ],
  [
    'environment variables that the code reads changed (VITE_API)',
    { after: fakeModules(fakeApp, { 'env:VITE_API': '1' }) },
  ],
  [
    "values of Vite's `define` changed (__DEV__)",
    { after: fakeModules(fakeApp, { 'define:__DEV__': '1' }) },
  ],
  [
    "the bundler's own part of the bundle changed (preludes)",
    { after: fakeModules(fakeApp, { preludes: '1' }) },
  ],
  [
    'the browser changed: Chromium 141 > Chromium 142',
    {
      before: fakeModules(fakeApp, { 'run:browser': 'Chromium 141' }),
      after: fakeModules(fakeApp, { 'run:browser': 'Chromium 142' }),
    },
  ],
  [
    'the viewport changed: none > 390x844',
    { after: fakeModules(fakeApp, { 'run:viewport': '390x844' }) },
  ],
  [
    'the appearance changed: dark > none',
    { before: fakeModules(fakeApp, { 'run:appearance': 'dark' }) },
  ],
  ['the app has no list', { found: { missing: 'the app has no list' } }],
  ['there is no baseline yet', { server: { baseline: null } }],
  [
    'build #41 has no module list. The next build of the default branch will have one',
    { server: { baseline: fakeBaseline([], { hasModules: false }) } },
  ],
  [
    'build #41 has no module list. The next build of the default branch will have one',
    { server: { modules: new Uint8Array([1, 2, 3]) } },
  ],
  [
    'the module list of build #41 could not be read: socket hang up',
    { server: { modules: new Error('socket hang up') } },
  ],
  ['this targus server is too old to compare with a baseline', { server: { baseline: 'old' } }],
  [
    'this is the default branch. Use --only-changed=always to include it',
    { input: { isDefaultBranch: true } },
  ],
];

describe('onlyChangedStories captures everything', () => {
  it.each(reasons)('when %s', async (reason, compared) => {
    const { choice, leftOut, lines, report } = await compare(compared);

    expect(lines).toEqual([`only-changed: capturing everything: ${reason}`]);
    expect(report?.capturedEverything).toBe(reason);
    expect(leftOut).toEqual([]);
    expect(choice).toMatchObject({ baselineBuildId: null, allLeftOut: null });
  });

  it('when no story is in a bundled file', async () => {
    const index = fakeIndex.map((story) => ({ ...story, importPath: `./app/${story.id}.tsx` }));
    const { leftOut, lines, report } = await compare({ index });
    const reason =
      'the story paths do not match the bundled files. Run the bundler from the folder that has ' +
      'the Storybook config folder';

    expect(leftOut).toEqual([]);
    expect(lines.at(-1)).toBe(`only-changed: capturing everything: ${reason}`);
    expect(report?.capturedEverything).toBe(reason);
  });

  it('when the server no longer has the list it said it had', async () => {
    const lines: string[] = [];
    const api = createFakeTargusApi({ baseline: fakeBaseline() });
    const { choose } = onlyChangedStories({
      ...{ api, place: fakePlace, isDefaultBranch: false, log: (line) => lines.push(line) },
    });

    await choose({ modules: fakeModules() });
    expect(lines).toEqual([
      'only-changed: capturing everything: build #41 has no module list. The next build of the ' +
        'default branch will have one',
    ]);
  });
});

describe('onlyChangedStories errors', () => {
  it('ends the run when the server fails, before anything is captured', async () => {
    const api = {
      ...createFakeTargusApi(),
      findBaseline: () => Promise.reject(new TargusError('internal', 'out of order')),
    };
    await expect(compare({ input: { api } })).rejects.toThrow('out of order');
  });
});

describe('onlyChangedSetting', () => {
  it('takes the flag, then the config, and is off without either', () => {
    expect(onlyChangedSetting({}, null)).toBe(false);
    expect(onlyChangedSetting({}, { onlyChanged: 'always' })).toBe('always');
    expect(onlyChangedSetting({ onlyChanged: false }, { onlyChanged: true })).toBe(false);
    expect(onlyChangedSetting({ onlyChanged: true }, { onlyChanged: 'always' })).toBe(true);
  });

  it('refuses the flag with --from-capture, and ignores the config there', () => {
    const fromCapture = 'capture';
    expect(onlyChangedSetting({ fromCapture }, { onlyChanged: true })).toBe(false);
    expect(onlyChangedSetting({ fromCapture, onlyChanged: false }, null)).toBe(false);
    expect(() => onlyChangedSetting({ fromCapture, onlyChanged: true }, null)).toThrow(
      '--only-changed chooses what to capture, and --from-capture is already captured',
    );
  });
});
