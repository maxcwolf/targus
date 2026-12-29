import { describe, expect, it } from 'vitest';

import { ApiRequestError, OutdatedPageError } from '../api-client/index.ts';
import { createQueryClient } from './query-client.ts';

describe('createQueryClient', () => {
  it('retries transient failures but never 4xx answers or ones it cannot read', () => {
    const retry = createQueryClient().getDefaultOptions().queries?.retry;
    if (typeof retry !== 'function') throw new Error('expected a retry function');

    expect(retry(0, new ApiRequestError(401, '/api/me', null))).toBe(false);
    expect(retry(0, new ApiRequestError(503, '/api/me', null))).toBe(true);
    expect(retry(0, new OutdatedPageError({}))).toBe(false);
    expect(retry(2, new Error('network'))).toBe(false);
  });
});
