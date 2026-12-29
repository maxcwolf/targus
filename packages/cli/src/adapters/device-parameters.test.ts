import { describe, expect, it } from 'vitest';

import { withDeviceModes, withoutWebKeys } from './device-parameters.ts';

describe('withoutWebKeys', () => {
  it('keeps what a device captures by, and drops what only a web page has', () => {
    const chromatic = {
      delay: 300,
      disableSnapshot: false,
      modes: { dark: { theme: 'dark' } },
      viewports: [390],
      ignoreSelectors: ['.clock'],
    };

    expect(withoutWebKeys(chromatic)).toEqual({ delay: 300, disableSnapshot: false });
  });

  it('passes on what is not an object, for the schema to refuse', () => {
    expect(withoutWebKeys(undefined)).toBeUndefined();
    expect(withoutWebKeys('all')).toBe('all');
  });
});

describe('withDeviceModes', () => {
  it('captures modes that differ only in their viewport once, under the first name', () => {
    const modes = {
      'dark phone': { theme: 'dark', viewport: 'phone' },
      'dark tablet': { theme: 'dark', viewport: 'tablet' },
      french: { locale: 'fr' },
    };

    expect(withDeviceModes({ delay: 10, modes })).toEqual({
      delay: 10,
      modes: { 'dark phone': { theme: 'dark' }, french: { locale: 'fr' } },
    });
  });

  it('has no modes left when they are only viewports', () => {
    const modes = { phone: { viewport: 'phone' }, tablet: { viewport: 'tablet' } };

    expect(withDeviceModes({ modes })).toEqual({ modes: {} });
  });

  it('does not count a mode that the story disables, unless it disables them all', () => {
    const phone = { viewport: 'phone' };
    const disabled = { disable: true };

    expect(withDeviceModes({ modes: { phone, tablet: disabled } })).toEqual({ modes: {} });
    expect(withDeviceModes({ modes: { tablet: disabled } })).toEqual({
      modes: { tablet: disabled },
    });
  });

  it('keeps a mode with the default globals beside another one', () => {
    const modes = { light: { viewport: 'phone' }, dark: { theme: 'dark' } };

    expect(withDeviceModes({ modes })).toEqual({ modes: { light: {}, dark: { theme: 'dark' } } });
  });

  it('passes on what is not a set of modes, for the schema to refuse', () => {
    expect(withDeviceModes(undefined)).toBeUndefined();
    expect(withDeviceModes({ modes: ['dark'] })).toEqual({ modes: ['dark'] });
    expect(withDeviceModes({ modes: { dark: 'dark' } })).toEqual({ modes: { dark: 'dark' } });
  });
});
