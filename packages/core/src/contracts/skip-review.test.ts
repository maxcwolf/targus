import { describe, expect, it } from 'vitest';

import { SkipReviewRequest, SkipReviewResponse } from './skip-review.ts';

const sha = 'a'.repeat(40);

describe('SkipReviewRequest', () => {
  it('names a commit, a platform and a target, which is empty for the only one', () => {
    expect(SkipReviewRequest.parse({ sha, platform: 'ios' })).toEqual({
      sha,
      platform: 'ios',
      target: '',
    });
    expect(SkipReviewRequest.safeParse({ sha: 'abc', platform: 'ios' }).success).toBe(false);
    expect(SkipReviewRequest.safeParse({ sha }).success).toBe(false);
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
