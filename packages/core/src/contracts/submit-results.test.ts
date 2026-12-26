import { describe, expect, it } from 'vitest';

import { StoryResult } from './submit-results.ts';

const result = {
  storyId: 'button--primary',
  state: 'changed',
  imageHash: 'a'.repeat(64),
  width: 1179,
  height: 2556,
  baselineHash: 'b'.repeat(64),
  diffHash: 'c'.repeat(64),
  diffRatio: 0.02,
  error: null,
  blank: false,
};

function issues(story: Record<string, unknown>) {
  const parsed = StoryResult.safeParse(story);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
}

describe('StoryResult baselineHash', () => {
  it('carries the baseline the CLI diffed against', () => {
    expect(StoryResult.parse(result).baselineHash).toBe(result.baselineHash);
  });

  it('is required, so a result that does not say what it diffed against is refused', () => {
    const withoutBaseline = Object.entries(result).filter(([key]) => key !== 'baselineHash');

    expect(issues(Object.fromEntries(withoutBaseline))).toEqual(['baselineHash']);
  });

  it('is null for a story with no baseline, which has no diff either', () => {
    const fresh = { ...result, state: 'new', baselineHash: null };

    expect(issues({ ...fresh, diffHash: null, diffRatio: null })).toEqual([]);
    expect(issues(fresh)).toEqual(['diffRatio', 'diffHash']);
    expect(issues({ ...fresh, diffHash: null })).toEqual(['diffRatio']);
    expect(issues({ ...fresh, diffHash: null, diffRatio: null, diffPixels: 3 })).toEqual([
      'diffPixels',
    ]);
    expect(issues({ ...fresh, diffHash: null, diffRatio: null, sizeChanged: true })).toEqual([
      'sizeChanged',
    ]);
  });

  it('must be a sha256 digest', () => {
    expect(issues({ ...result, baselineHash: 'nope' })).toEqual(['baselineHash']);
  });
});

describe('StoryResult diff measurement', () => {
  it('reads a result from a CLI that predates the fields as not measured', () => {
    expect(StoryResult.parse(result)).toMatchObject({
      diffPixels: null,
      diffThreshold: null,
      diffIncludeAntiAliasing: null,
      ignoredRegions: [],
      sizeChanged: false,
    });
  });

  it('carries the pixels counted, how they were counted and what was left out', () => {
    const measured = {
      diffPixels: 42,
      diffThreshold: 0.2,
      diffIncludeAntiAliasing: true,
      ignoredRegions: [{ x: 0, y: 2454, width: 1179, height: 102 }],
      sizeChanged: true,
    };

    expect(StoryResult.parse({ ...result, ...measured })).toMatchObject(measured);
    expect(issues({ ...result, diffPixels: 1.5 })).toEqual(['diffPixels']);
    expect(issues({ ...result, diffThreshold: 2 })).toEqual(['diffThreshold']);
    const outside = { x: -1, y: 0, width: 1, height: 1 };
    expect(issues({ ...result, ignoredRegions: [outside] })).toEqual(['ignoredRegions.0.x']);
  });
});

describe('StoryResult state', () => {
  it('refuses a skipped story, which has no result and is named in the request', () => {
    const none = { imageHash: null, width: null, height: null, diffHash: null, diffRatio: null };

    expect(issues({ ...result, ...none, state: 'skipped' })).toEqual(['state']);
  });
});
