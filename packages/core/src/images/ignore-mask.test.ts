import { describe, expect, it } from 'vitest';

import { ignoreMask } from './ignore-mask.ts';

const rows = (mask: Uint8Array | undefined, width: number): string[] => {
  const text = [...(mask ?? [])].join('');
  return text.match(new RegExp(`.{${width}}`, 'g')) ?? [];
};

describe('ignoreMask', () => {
  it('is not needed when every pixel is compared', () => {
    expect(ignoreMask({ width: 3, height: 2 }, { width: 3, height: 2 }, [])).toBeUndefined();
  });

  it('leaves out what only one image covers', () => {
    const mask = ignoreMask({ width: 4, height: 3 }, { width: 2, height: 2 }, []);

    expect(rows(mask, 4)).toEqual(['0011', '0011', '1111']);
  });

  it('leaves out each region, and drops the part outside the canvas', () => {
    const canvas = { width: 5, height: 4 };
    const mask = ignoreMask(canvas, canvas, [
      { x: 1, y: 0, width: 2, height: 1 },
      { x: 3, y: 2, width: 9, height: 9 },
      { x: 9, y: 1, width: 2, height: 1 },
      { x: 0, y: 9, width: 2, height: 1 },
      { x: 0, y: 1, width: 0, height: 1 },
    ]);

    expect(rows(mask, 5)).toEqual(['01100', '00000', '00011', '00011']);
  });
});
