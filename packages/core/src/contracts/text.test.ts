import { describe, expect, it } from 'vitest';

import { CreateBuildRequest } from './create-build.ts';
import { maxStoryErrorLength, maxStories } from './text.ts';
import { StoryResult, SubmitResultsRequest } from './submit-results.ts';

const failed = {
  storyId: 'button--primary',
  title: 'Button',
  name: 'Primary',
  state: 'error',
  imageHash: null,
  width: null,
  height: null,
  baselineHash: null,
  diffHash: null,
  diffRatio: null,
  error: 'boom',
  blank: false,
};
const build = {
  sha: 'a'.repeat(40),
  branch: 'main',
  prNumber: null,
  mergeBaseSha: null,
  ancestors: [],
  trigger: 'main',
  device: 'iPhone 17',
  snapshots: [],
};

function refused(schema: typeof StoryResult | typeof CreateBuildRequest, value: object) {
  const parsed = schema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
}

describe('text people read about a story', () => {
  it('is cut to a length every database stores, instead of losing the build over it', () => {
    const long = 'x'.repeat(2_100_000);
    const parsed = StoryResult.parse({ ...failed, error: long, title: long, name: long });

    expect(parsed.error).toHaveLength(maxStoryErrorLength);
    expect(parsed.error?.endsWith('xx…')).toBe(true);
    expect(parsed.title).toHaveLength(500);
    expect(parsed.name).toHaveLength(500);
  });

  it('keeps text within the limit as it is', () => {
    const error = `é😀${'x'.repeat(maxStoryErrorLength - 3)}`;

    expect(StoryResult.parse({ ...failed, error }).error).toBe(error);
  });

  it('replaces what Postgres cannot store: a NUL, and half of an emoji', () => {
    const parsed = StoryResult.parse({ ...failed, error: 'boom \0 \ud83d here', name: '\0' });

    expect(parsed.error).toBe('boom \ufffd \ufffd here');
    expect(parsed.name).toBe('\ufffd');
  });

  it('does not leave half an emoji where it cuts', () => {
    const error = `${'x'.repeat(maxStoryErrorLength - 2)}😀😀`;

    expect(StoryResult.parse({ ...failed, error }).error).toBe(
      `${'x'.repeat(maxStoryErrorLength - 2)}\ufffd…`,
    );
  });
});

describe('names that identify something', () => {
  it.each([
    ['storyId', 'x'.repeat(501)],
    ['storyId', 'button\0primary'],
    ['storyId', 'button\ud83d'],
    ['variant', 'x'.repeat(121)],
    ['variant', 'a\0b'],
  ])('refuses a result whose %s cannot be stored as it is', (field, value) => {
    expect(refused(StoryResult, { ...failed, [field]: value })).toEqual([field]);
  });

  it.each([
    ['branch', 'x'.repeat(256)],
    ['branch', 'main\0'],
    ['device', 'x'.repeat(256)],
    ['device', '\0'],
  ])('refuses a build whose %s cannot be stored as it is', (field, value) => {
    expect(refused(CreateBuildRequest, { ...build, [field]: value })).toEqual([field]);
  });

  it('takes a branch with a slash, an accent and an emoji', () => {
    expect(refused(CreateBuildRequest, { ...build, branch: 'féature/😀' })).toEqual([]);
  });
});

describe('the number of stories in a request', () => {
  it('is bounded', () => {
    const skipped = { storyId: 'button--primary', reason: 'filter' };
    const request = { durationMs: 1, maxDiffPixels: 20 };
    const tooMany = Array.from({ length: maxStories + 1 }, () => skipped);

    expect(
      SubmitResultsRequest.safeParse({ ...request, results: [], skipped: tooMany }).error?.issues,
    ).toMatchObject([{ path: ['skipped'], message: 'a build has at most 8000 stories' }]);
    expect(
      SubmitResultsRequest.safeParse({ ...request, results: [], skipped: tooMany.slice(1) })
        .success,
    ).toBe(true);
  });
});
