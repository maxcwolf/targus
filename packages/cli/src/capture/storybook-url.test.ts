import { describe, expect, it } from 'vitest';

import { storyUrl } from './storybook-url.ts';

const plain = 'http://sb/iframe.html?id=a--b&viewMode=story&chromatic=true';

describe('storyUrl', () => {
  it('opens one story with the marker isChromatic() looks for', () => {
    expect(storyUrl('http://sb', 'a--b')).toBe(plain);
    expect(storyUrl('http://sb', 'フォーム--a')).toContain('id=%E3%83%95');
  });

  it('writes globals the way Storybook reads them from the URL', () => {
    const globals = { theme: 'dark blue', rtl: false, scale: 1.5, locale: null, accent: '#1E1E1E' };
    expect(storyUrl('http://sb', 'a--b', globals)).toBe(
      `${plain}&globals=theme:dark%20blue;rtl:!false;scale:1.5;locale:!null;accent:!hex(1E1E1E)`,
    );
    expect(storyUrl('http://sb', 'a--b', { backgrounds: { value: '#000', grid: true } })).toBe(
      `${plain}&globals=backgrounds.value:!hex(000);backgrounds.grid:!true`,
    );
  });

  it('leaves out what Storybook would drop or read as something else', () => {
    const globals = {
      theme: 'brand/dark',
      fontScale: '2',
      tiny: 1e-9,
      list: ['a'],
      nested: { ok: 'yes', bad: { url: 'a.b' } },
      dotted: { 'a.b': 'x' },
      'a.b': 'x',
      'key/slash': 'x',
    };
    expect(storyUrl('http://sb', 'a--b', globals)).toBe(plain);
  });
});
