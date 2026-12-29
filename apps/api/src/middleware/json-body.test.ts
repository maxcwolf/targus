import { CreateBuildResponse } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { adminToken, bearer, call, createTestProject } from '../../test/support/api.ts';
import { createBuildRequest, imageHash, sha } from '../../test/support/fixtures.ts';

const kilobyte = 1024;

/** Sends `text` as JSON, without a content-length when `streamed`, as a chunked upload has none. */
function send(path: string, headers: Record<string, string>, text: string, streamed = false) {
  const body = streamed ? new Blob([text]).stream() : text;
  return call(path, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body,
    duplex: 'half',
  } as RequestInit);
}

describe('jsonBody', () => {
  it.each([false, true])('refuses more than 64 KB by default (streamed: %s)', async (streamed) => {
    const admin = bearer(adminToken);
    const project = { githubOrg: 'example-org', installationId: null, repo: 'a/b', name: 'x' };
    const huge = JSON.stringify({ ...project, name: 'x'.repeat(64 * kilobyte) });

    const response = await send('/api/admin/projects', admin, huge, streamed);

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: { code: 'bad_request', message: 'request body larger than 64 KB' },
    });
  });

  it('checks who asks before it reads the body', async () => {
    const response = await send('/api/admin/projects', bearer('no'), 'x'.repeat(65 * kilobyte));

    expect(response.status).toBe(401);
  });

  it.each([false, true])(
    'reads a build of thousands of stories, up to 5 MB (streamed: %s)',
    async (streamed) => {
      const { token } = await createTestProject();
      const snapshots = Array.from({ length: 3000 }, (_, index) => ({
        variant: 'default',
        imageHash: imageHash('a'),
        width: 1206,
        height: 2622,
        storyId: `très-long--story-${String(index)}`,
      }));
      const text = JSON.stringify(createBuildRequest(sha('a'), { snapshots }));

      const opened = await send('/api/builds', bearer(token), text, streamed);
      const { build } = CreateBuildResponse.parse(await opened.json());
      const results = `/api/builds/${build.id}/results`;
      const huge = await send(results, bearer(token), ' '.repeat(5 * kilobyte * kilobyte + 1));

      expect(text.length).toBeGreaterThan(400 * kilobyte);
      expect(opened.status).toBe(201);
      expect(huge.status).toBe(413);
    },
  );

  it('says what is wrong with a body that is no JSON, or none at all', async () => {
    const admin = bearer(adminToken);

    for (const text of ['{', '']) {
      const response = await send('/api/admin/projects', admin, text);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { message: 'request body is not valid JSON' },
      });
    }
  });
});
