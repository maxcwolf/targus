import { describe, expect, it } from 'vitest';

import { fileStem } from './variant.ts';

describe('fileStem', () => {
  it('escapes what a file name cannot hold and keeps letters of any alphabet', () => {
    expect(fileStem('a--b@50% <"dark">/rtl:*?|\\\n')).toBe(
      'a--b@50%25 %3C%22dark%22%3E%2Frtl%3A%2A%3F%7C%5C%0A',
    );
    expect(fileStem('フォーム--入力')).toBe('フォーム--入力');
  });

  it('cuts a long name between characters and tells two of them apart', () => {
    const long = 'デザインシステム'.repeat(20);
    const one = fileStem(`${long}--a`);
    const other = fileStem(`${long}--b`);
    expect(one).toMatch(/^(デザインシステム)+[デザインシステム]*-[0-9a-f]{16}$/);
    expect(one).not.toBe(other);
    expect(Buffer.byteLength(`${one}.diff.png`)).toBeLessThanOrEqual(255);
    expect(fileStem('x'.repeat(200))).toBe('x'.repeat(200));
    expect(fileStem('x'.repeat(201))).toHaveLength(200);
  });
});
