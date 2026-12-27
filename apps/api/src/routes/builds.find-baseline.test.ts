import { FindBaselineResponse, maxNearAncestors, maxOlderAncestors } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { createTestProject, postJson } from '../../test/support/api.ts';
import { imageHash, sha, storyResult } from '../../test/support/fixtures.ts';
import { projectWithBuild } from '../../test/support/review.ts';

const line = { branch: 'feature', prNumber: 3, mergeBaseSha: sha('a'), ancestors: [] };

describe('POST /api/builds/baseline', () => {
  it('answers the build of the merge base to its own project only', async () => {
    const { token, buildId } = await projectWithBuild(
      [storyResult('button', { imageHash: imageHash('1') })],
      { main: true },
    );
    const { token: other } = await createTestProject();
    const ask = async (as: string) => {
      const response = await postJson('/api/builds/baseline', as, { ...line, platform: 'ios' });
      expect(response.status).toBe(200);
      return FindBaselineResponse.parse(await response.json()).baseline;
    };

    expect(await ask(token)).toMatchObject({ id: buildId, sha: sha('a'), runtime: null });
    expect(await ask(other)).toBeNull();
  });

  it('takes the longest history the CLI sends', async () => {
    const { token } = await createTestProject();
    const shas = (count: number, digit: string) => Array.from({ length: count }, () => sha(digit));

    const response = await postJson('/api/builds/baseline', token, {
      ...line,
      ancestors: shas(maxNearAncestors, 'b'),
      olderAncestors: shas(maxOlderAncestors, 'c'),
    });

    expect(response.status).toBe(200);
  });

  it('refuses a wrong token and a request without a branch', async () => {
    const { token } = await createTestProject();

    const wrong = await postJson('/api/builds/baseline', 'nope', line);
    const invalid = await postJson('/api/builds/baseline', token, { ...line, branch: undefined });

    expect([wrong.status, invalid.status]).toEqual([401, 400]);
  });
});
