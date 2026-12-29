import { describe, expect, it } from 'vitest';

import { Modes, modesParameter, toCaptureModes } from './capture-modes.ts';

describe('Modes', () => {
  it('reads globals, viewports and disabled modes', () => {
    const modes = Modes.parse({
      default: { fontScale: 1 },
      'max font scale': { fontScale: 1.5, reduced: true },
      desktop: { viewport: { width: 1280, height: 900 }, theme: 'dark' },
      narrow: { viewport: 390 },
      pixels: { viewport: '600px' },
      off: { disable: true, theme: 'dark' },
    });
    expect(toCaptureModes(modes)).toEqual([
      { name: 'default', globals: { fontScale: 1 }, viewport: null },
      { name: 'max font scale', globals: { fontScale: 1.5, reduced: true }, viewport: null },
      { name: 'desktop', globals: { theme: 'dark' }, viewport: { width: 1280, height: 900 } },
      { name: 'narrow', globals: {}, viewport: { width: 390, height: null } },
      { name: 'pixels', globals: {}, viewport: { width: 600, height: null } },
    ]);
  });

  it('takes a viewport with one side, sides as text, and globals of any JSON value', () => {
    const modes = Modes.parse({
      width: { viewport: { width: 320 } },
      height: { viewport: { height: '500px' } },
      text: { viewport: '600' },
      dark: { backgrounds: { value: '#1E1E1E', grid: false }, tags: ['a', null] },
    });
    expect(toCaptureModes(modes)).toEqual([
      { name: 'width', globals: {}, viewport: { width: 320, height: null } },
      { name: 'height', globals: {}, viewport: { width: null, height: 500 } },
      { name: 'text', globals: {}, viewport: { width: 600, height: null } },
      {
        name: 'dark',
        globals: { backgrounds: { value: '#1E1E1E', grid: false }, tags: ['a', null] },
        viewport: null,
      },
    ]);
  });

  it('refuses unknown viewport names, impossible sizes, globals JSON cannot hold and bad names', () => {
    for (const viewport of ['iphone14', '0px', '50%', 0, {}]) {
      expect(Modes.safeParse({ phone: { viewport } }).success).toBe(false);
    }
    expect(Modes.safeParse({ dark: { theme: () => 'dark' } }).success).toBe(false);
    expect(Modes.safeParse({ '': {} }).success).toBe(false);
    expect(Modes.safeParse({ 'a\nb': {} }).success).toBe(false);
  });
});

describe('a disabled mode', () => {
  it('is not wrong about anything else it says', () => {
    const modes = Modes.parse({ off: { disable: true, viewport: 'nope', theme: () => 'dark' } });

    expect(toCaptureModes(modes)).toEqual([]);
  });
});

describe('modesParameter', () => {
  it('is absent when there is no mode, and empty when every mode is disabled', () => {
    expect(modesParameter(undefined)).toEqual({});
    expect(modesParameter({})).toEqual({});
    expect(modesParameter({ off: { disable: true } })).toEqual({ modes: [] });
  });
});
