import { describe, expect, it } from 'vitest';

import { GetBuildResponse } from './index.ts';

const { newerBuild } = GetBuildResponse.shape;

describe('GetBuildResponse newerBuild', () => {
  it('names the newer build, and may be left out as an older server does', () => {
    expect(newerBuild.parse({ id: 'build-9', number: 9 })).toEqual({ id: 'build-9', number: 9 });
    expect(newerBuild.parse(undefined)).toBeUndefined();
    expect(newerBuild.safeParse({ id: '', number: 9 }).success).toBe(false);
    expect(newerBuild.safeParse({ id: 'build-9', number: 0 }).success).toBe(false);
  });
});
