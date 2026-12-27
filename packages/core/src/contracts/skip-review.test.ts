import { describe, expect, it } from 'vitest';

import { SkipReviewRequest, SkipReviewResponse } from './skip-review.ts';

const sha = 'a'.repeat(40);

describe('SkipReviewRequest', () => {
  it('names a commit, a platform and a target, which is empty for the only one', () => {
    expect(SkipReviewRequest.parse({ sha, platform: 'ios' })).toEqual({
      sha,
      platform: 'ios',
      target: '',
      outcome: 'skipped',
      ciUrl: null,
    });
    expect(SkipReviewRequest.safeParse({ sha: 'abc', platform: 'ios' }).success).toBe(false);
    expect(SkipReviewRequest.safeParse({ sha }).success).toBe(false);
  });
});

describe('SkipReviewRequest of a run that did not finish', () => {
  it('says so, and links to the CI job only over http', () => {
    const failed = { sha, platform: 'ios', target: 'ipad', outcome: 'failed' };
    const ciUrl = 'https://ci.example.com/jobs/7';

    expect(SkipReviewRequest.parse({ ...failed, ciUrl })).toEqual({ ...failed, ciUrl });
    expect(SkipReviewRequest.safeParse({ ...failed, ciUrl: 'javascript:1' }).success).toBe(false);
    expect(SkipReviewRequest.safeParse({ ...failed, outcome: 'passed' }).success).toBe(false);
  });
});

describe('SkipReviewResponse', () => {
  it('says why no status was sent', () => {
    for (const notPosted of [null, 'has_build', 'no_installation', 'no_github_app', 'failed']) {
      expect(SkipReviewResponse.safeParse({ check: 'targus/ios', notPosted }).success).toBe(true);
    }
    expect(SkipReviewResponse.safeParse({ check: 'targus/ios' }).success).toBe(false);
  });
});
