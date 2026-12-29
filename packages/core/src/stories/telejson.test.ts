import { describe, expect, it } from 'vitest';

import { fromTelejson, resolveTelejson } from './telejson.ts';

const decoded = (payload: unknown) => fromTelejson(payload, payload);

describe('fromTelejson', () => {
  it('puts back undefined and what was sent once for several places', () => {
    const payload = {
      sizes: ['ax5', '_undefined_'],
      again: '_duplicate_["args","0","sizes"]',
      odd: '_duplicate_?',
      count: 2,
      none: null,
    };
    expect(decoded(payload)).toEqual({
      sizes: ['ax5', undefined],
      again: ['ax5', undefined],
      odd: undefined,
      count: 2,
      none: null,
    });
  });

  it('gives up on a value that contains itself', () => {
    const payload = { self: '_duplicate_["args","0"]' };
    expect(JSON.stringify(decoded(payload))).toBe(
      '{"self":{"self":{"self":{"self":{"self":{}}}}}}',
    );
  });
});

describe('resolveTelejson', () => {
  it('follows a path of the websocket and of the page, which start differently', () => {
    const payload = { sizes: ['s', 'l'], args: { 0: 'zero' } };
    for (const start of ['"args","0"', '"event","args","0"']) {
      expect(resolveTelejson(`_duplicate_[${start},"sizes"]`, payload)).toEqual(['s', 'l']);
      expect(resolveTelejson(`_duplicate_[${start},"args","0"]`, payload)).toBe('zero');
      expect(resolveTelejson(`_duplicate_[${start}]`, payload)).toBe(payload);
    }
  });

  it('finds nothing for a path that leads nowhere, or out of the message', () => {
    for (const path of [
      '["args","0","no"]',
      '["args","0","__proto__"]',
      '["x"]',
      '[0]',
      '{',
      '7',
    ]) {
      expect(resolveTelejson(`_duplicate_${path}`, { a: 1 })).toBeUndefined();
    }
  });
});
