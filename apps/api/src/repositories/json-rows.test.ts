import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { jsonChunks } from './json-rows.ts';

describe('jsonChunks', () => {
  it('starts another array when the next value would make the string too long', () => {
    expect(jsonChunks(['aa', 'bb', 'cc'], 10)).toEqual(['["aa","bb"]', '["cc"]']);
  });

  it('gives a value longer than the limit an array of its own', () => {
    expect(jsonChunks(['a', 'x'.repeat(20), 'b'], 10)).toHaveLength(3);
    expect(jsonChunks([])).toEqual([]);
  });

  it('fits in a D1 parameter when every character takes three bytes', async () => {
    const texts = Array.from({ length: 600 }, () => '漢'.repeat(4000));

    const chunks = jsonChunks(texts);
    const counts = await env.DB.batch<{ count: number }>(
      chunks.map((chunk) =>
        env.DB.prepare('SELECT count(*) AS count FROM json_each(?)').bind(chunk),
      ),
    );

    expect(counts.reduce((sum, { results }) => sum + (results[0]?.count ?? 0), 0)).toBe(600);
    for (const chunk of chunks) {
      expect(new TextEncoder().encode(chunk).length).toBeLessThan(2_000_000);
    }
  });
});
