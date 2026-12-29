import { SkipReviewResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { appWith, createTestProject, postJson } from '../../test/support/api.ts';
import { sha } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';

describe('POST /api/builds/skip', () => {
  it('posts the check for the project of the token', async () => {
    const github = createRecordingGitHub();
    const { token } = await createTestProject(42);

    const response = await postJson(
      '/api/builds/skip',
      token,
      { sha: sha('e'), platform: 'web' },
      appWith({ github }),
    );

    expect(response.status).toBe(200);
    expect(SkipReviewResponse.parse(await response.json())).toEqual({
      check: 'targus/web',
      notPosted: null,
    });
    expect(github.creates).toHaveLength(1);
  });

  it('refuses a wrong token and a request without a commit', async () => {
    const { token } = await createTestProject(42);

    const wrong = await postJson('/api/builds/skip', 'nope', { sha: sha('e'), platform: 'ios' });
    const unnamed = await postJson('/api/builds/skip', token, { platform: 'ios' });

    expect([wrong.status, unnamed.status]).toEqual([401, 400]);
  });
});
