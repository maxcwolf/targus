import { describe, expect, it } from 'vitest';

import { call } from '../../test/support/api.ts';

describe('a NUL in an address', () => {
  it.each([
    '/api/builds/a%00b',
    '/api/projects/p/builds?branch=a%00b',
    '/api/storybook-files/t/iframe.html%00',
  ])('is refused before anything reads it: %s', async (path) => {
    const response = await call(path);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'bad_request' } });
  });

  it('is not taken for a percent sign that was escaped', async () => {
    expect((await call('/api/builds/a%2500b')).status).toBe(401);
  });
});
