import { describe, expect, it } from 'vitest';

import { maxQuarantineReasonLength, QuarantineRequest } from './quarantine.ts';

describe('QuarantineRequest', () => {
  it('is for the one variant unless it says otherwise', () => {
    expect(QuarantineRequest.parse({ reason: 'x' }).allVariants).toBe(false);
  });

  const reason = (text: string) => QuarantineRequest.safeParse({ reason: text }).data?.reason;

  it('asks for a reason of a sensible length that every database can store', () => {
    expect(reason('  the clock is not frozen \n')).toBe('the clock is not frozen');
    expect(reason('x'.repeat(maxQuarantineReasonLength))).toHaveLength(maxQuarantineReasonLength);
    for (const text of [
      '',
      ' \n',
      'x'.repeat(maxQuarantineReasonLength + 1),
      'a\u0000b',
      'a\ud800',
    ]) {
      expect(reason(text)).toBeUndefined();
    }
  });
});
