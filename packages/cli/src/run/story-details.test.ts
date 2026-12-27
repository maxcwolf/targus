import { TargusError, type BuildStories, type SkippedStory, type StoryDetails } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { fitDetails, locateSources, uploadStoryDetails } from './story-details.ts';
import { createFakeTargusApi, type FakeTargusApiOptions } from './targus-api.fake.ts';

const story: StoryDetails = {
  title: 'Button',
  sourcePath: null,
  description: null,
  args: [{ name: 'label', value: '"Save"' }],
  play: 'none',
};
const prop = {
  ...{ name: 'label', type: 'string', required: true, description: null },
  ...{ defaultValue: null, control: null },
};
const component = { description: null, props: [prop] };

const document = (stories: Record<string, StoryDetails>): BuildStories => ({
  version: 1,
  components: Object.fromEntries(Object.values(stories).map(({ title }) => [title, component])),
  stories,
  thumbnails: {},
});

const sha = 'abcdef0'.padEnd(40, '0');
const repository = { folder: '', files: ['src/index.ts', 'src/Card.stories.tsx'] };

/** Upload the details of a run that left `skipped` out, against a build with a baseline. */
async function upload(
  details: BuildStories | undefined,
  options: FakeTargusApiOptions = {},
  skipped: SkippedStory[] = [],
  captured: { id: string; error: string | null }[] = [],
) {
  const api = createFakeTargusApi(options);
  const warnings: string[] = [];
  const warn = (line: string) => warnings.push(line);
  const created = { build: { id: 'build-1', number: 1 }, baselineBuildId: 'build-0' };
  await uploadStoryDetails(
    { api, report: { details, skipped, stories: captured }, git: { sha, repository }, warn },
    created,
  );
  return { api, warnings, stored: api.callsOf('putBuildStories')[0]?.stories };
}

describe('locateSources', () => {
  const files = [
    'src/A.stories.tsx',
    'apps/mobile/src/A.stories.tsx',
    'apps/mobile/src/Only.stories.tsx',
    'packages/ui/src/B.stories.tsx',
    'packages/ui/lib/xOnly.stories.tsx',
  ];
  const locate = (sourcePath: string | null, folder = '') => {
    const details = document({ a: { ...story, sourcePath } });
    return locateSources(details, { folder, files }).stories.a?.sourcePath;
  };

  it('puts the folder targus runs in before the path', () => {
    expect(locate('./src/A.stories.tsx')).toBe('src/A.stories.tsx');
    expect(locate('./src/A.stories.tsx', 'apps/mobile/')).toBe('apps/mobile/src/A.stories.tsx');
    expect(locate('../../packages/ui/src/B.stories.tsx', 'apps/mobile/')).toBe(
      'packages/ui/src/B.stories.tsx',
    );
  });

  it('finds the only such file when targus runs in another folder than Storybook', () => {
    expect(locate('./src/Only.stories.tsx')).toBe('apps/mobile/src/Only.stories.tsx');
    expect(locate('../ui/src/B.stories.tsx')).toBe('packages/ui/src/B.stories.tsx');
    expect(locate('./A.stories.tsx', 'docs/')).toBeNull();
    expect(locate('./src/A.stories.tsx', 'docs/')).toBeNull();
  });

  it('knows no path for a file that git does not have', () => {
    expect(locate('./src/untracked.stories.tsx')).toBeNull();
    expect(locate(null)).toBeNull();
    const details = document({ a: { ...story, sourcePath: './src/A.stories.tsx' } });
    expect(locateSources(details, null).stories.a?.sourcePath).toBeNull();
  });
});

describe('fitDetails', () => {
  const details = document({ a: story });
  const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

  it('leaves out the props first, then the args', () => {
    const noProps = { ...details, components: { Button: { description: null, props: [] } } };
    const noArgs = { ...noProps, stories: { a: { ...story, args: [] } } };
    expect(fitDetails(details)).toEqual({ details, left: null });
    expect(fitDetails(details, size(details) - 1)).toEqual({ details: noProps, left: 'the props' });
    expect(fitDetails(details, size(noProps) - 1)).toEqual({
      details: noArgs,
      left: 'the props and args',
    });
    expect(fitDetails(details, size(noArgs) - 1)).toBeNull();
  });
});

describe('uploadStoryDetails', () => {
  it('stores the details with the build, with a path to the files that are there', async () => {
    const details = document({ a: { ...story, sourcePath: './src/index.ts' } });
    const { stored, warnings } = await upload(details);
    expect(stored).toEqual(document({ a: { ...story, sourcePath: 'src/index.ts' } }));
    expect(warnings).toEqual([]);
  });

  it('sends nothing when the capture has no details', async () => {
    expect((await upload(undefined)).api.calls).toEqual([]);
    expect((await upload(document({}))).api.calls).toEqual([]);
  });

  it('takes the stories left out from the baseline build, and only those', async () => {
    const buildStories = document({
      a: { ...story, play: 'passed' },
      b: { ...story, title: 'Card', sourcePath: 'src/Card.stories.tsx' },
      gone: { ...story, title: 'Gone' },
    });
    const skipped = ['a', 'b', 'c'].map((storyId) => ({ storyId, reason: 'unaffected' as const }));
    const { stored } = await upload(document({ a: story }), { buildStories }, skipped);
    expect(Object.keys(stored?.components ?? {})).toEqual(['Button', 'Card']);
    expect(stored?.stories).toEqual({ a: story, b: buildStories.stories.b });
  });
});

describe('uploadStoryDetails of the stories left out', () => {
  it('links to no file that has moved since the baseline build', async () => {
    const buildStories = document({
      a: { ...story, sourcePath: 'src/Card.stories.tsx' },
      b: { ...story, sourcePath: 'src/Moved.stories.tsx' },
    });
    const skipped = ['a', 'b'].map((storyId) => ({ storyId, reason: 'filter' as const }));
    const { stored, warnings } = await upload(document({}), { buildStories }, skipped);
    const paths = Object.values(stored?.stories ?? {}).map(({ sourcePath }) => sourcePath);
    expect(paths).toEqual(['src/Card.stories.tsx', null]);
    expect(warnings).toEqual([]);
  });

  it('adds the props that only the stories left out know of', async () => {
    const other = { ...prop, name: 'tone' };
    const baseline = document({ b: story });
    const buildStories = {
      ...baseline,
      components: { Button: { description: 'A button', props: [other, prop] } },
    };
    const skipped = [{ storyId: 'b', reason: 'filter' as const }];
    const { stored } = await upload(document({ a: story }), { buildStories }, skipped);
    expect(stored?.components.Button).toEqual({ description: 'A button', props: [prop, other] });
  });

  it('stores what it has when the baseline build has none, or cannot be read', async () => {
    const skipped = [{ storyId: 'b', reason: 'filter' as const }];
    const none = await upload(document({ a: story }), {}, skipped);
    expect(none.stored).toEqual(document({ a: story }));
    expect(none.warnings).toEqual([]);

    const broken = { buildStories: new Error('no answer') };
    const failed = await upload(document({ a: story }), broken, skipped);
    expect(failed.stored).toEqual(document({ a: story }));
    expect(failed.warnings).toEqual([
      'warning: the props and args of the stories left out are missing: no answer',
    ]);
  });
});

describe('uploadStoryDetails when it goes wrong', () => {
  it('warns and lets the run go on', async () => {
    const putBuildStoriesError = new TargusError('not_found', 'no such route');
    const { warnings } = await upload(document({ a: story }), { putBuildStoriesError });
    expect(warnings).toEqual([
      'warning: the props and args of the stories were not stored: no such route',
    ]);
  });
});

describe('uploadStoryDetails and what is missing', () => {
  it('says so when git has none of the story files', async () => {
    const at = (sourcePath: string) => ({ ...story, sourcePath });
    const none = await upload(document({ a: at('./x/A.stories.tsx'), b: at('./x/B.stories.tsx') }));
    expect(none.warnings).toEqual([
      'warning: the stories have no link to their files: commit abcdef0 has none of them, such as ' +
        './x/A.stories.tsx',
    ]);
    const some = await upload(document({ a: at('./src/index.ts'), b: at('./x/B.stories.tsx') }));
    expect(some.warnings).toEqual([]);
  });

  it('says so when git could not list the files', async () => {
    const unread: string[] = [];
    await uploadStoryDetails(
      {
        api: createFakeTargusApi(),
        report: {
          details: document({ a: { ...story, sourcePath: './src/index.ts' } }),
          skipped: [],
          stories: [],
        },
        git: { sha, repository: null },
        warn: (line) => unread.push(line),
      },
      { build: { id: 'build-1', number: 1 }, baselineBuildId: null },
    );
    expect(unread).toEqual([
      'warning: the stories have no link to their files: git could not list the files of ' +
        'commit abcdef0',
    ]);
  });
});

describe('uploadStoryDetails and what a large or silent Storybook lacks', () => {
  it('names the captured stories that nothing is known of', async () => {
    const captured = ['a', 'b', 'b', 'c', 'd', 'e'].map((id) => ({ id, error: null }));
    const failed = { id: 'f', error: 'boom' };
    const { warnings } = await upload(document({ a: story }), {}, [], [...captured, failed]);
    expect(warnings).toEqual([
      'warning: Storybook did not say what these stories are made of: b, c, d and 1 more',
    ]);
    const older = await upload(undefined, {}, [], captured);
    expect(older.warnings).toEqual([]);
  });

  it('says what a very large Storybook goes without', async () => {
    const many = (args: StoryDetails['args'], description: string | null) =>
      document(
        Object.fromEntries(
          Array.from({ length: 6000 }, (_, id) => [String(id), { ...story, args, description }]),
        ),
      );
    const args = [{ name: 'text', value: 'x'.repeat(300) }];
    const cut = await upload(many(args, null));
    expect(cut.stored?.stories['7']?.args).toEqual([]);
    expect(cut.warnings).toEqual([
      'warning: the details of the stories are too large, so the props and args were left out',
    ]);
    const refused = await upload(many([], 'x'.repeat(300)));
    expect(refused.stored).toBeUndefined();
    expect(refused.warnings).toEqual([
      'warning: the props and args of the stories were not stored: they are too large',
    ]);
  });
});
