import { describe, expect, it } from 'vitest';

import { parseCaptureParameters, unsupportedChromaticKeys } from './capture-parameters.ts';

const defaults = { ok: true, parameters: { delay: null, skip: false } };

describe('parseCaptureParameters', () => {
  it('applies the defaults when a story sets neither', () => {
    expect(parseCaptureParameters({})).toEqual(defaults);
    expect(parseCaptureParameters({ targus: null, chromatic: null })).toEqual(defaults);
  });

  it('takes each parameter from targus when it is set there, else from chromatic', () => {
    const chromatic = { delay: 600, modes: { dark: { theme: 'dark' } }, ignoreSelectors: ['.ad'] };
    const modes = [{ name: 'dark', globals: { theme: 'dark' }, viewport: null }];
    expect(parseCaptureParameters({ targus: { contentSizes: ['ax5'] }, chromatic })).toEqual({
      ok: true,
      parameters: {
        delay: 600,
        skip: false,
        modes,
        ignoreSelectors: ['.ad'],
        contentSizes: ['ax5'],
      },
    });
    expect(parseCaptureParameters({ targus: { delay: 0 }, chromatic })).toMatchObject({
      parameters: { delay: 0, modes },
    });
  });

  it('lets targus.skip decide over what Chromatic is told', () => {
    const chromatic = { disableSnapshot: true };
    expect(parseCaptureParameters({ targus: { contentSizes: ['ax5'] }, chromatic })).toMatchObject({
      parameters: { skip: true },
    });
    expect(parseCaptureParameters({ targus: { skip: false }, chromatic })).toEqual(defaults);
    expect(
      parseCaptureParameters({ targus: { skip: true }, chromatic: { disable: false } }),
    ).toMatchObject({ parameters: { skip: true } });
  });

  it('skips a story whose other parameters are invalid', () => {
    const chromatic = { disableSnapshot: true, modes: { a: { viewport: 'nope' } } };
    expect(parseCaptureParameters({ chromatic })).toMatchObject({
      ok: true,
      parameters: { skip: true },
    });
  });

  it('reports an invalid parameters.targus even when chromatic is valid', () => {
    const parsed = parseCaptureParameters({ targus: { delay: -1 }, chromatic: { delay: 5 } });
    expect(parsed.ok).toBe(false);
    expect(parsed.ok ? '' : parsed.message).toMatch(/^invalid parameters\.targus: delay/);
  });
});

describe('parseCaptureParameters of parameters.chromatic', () => {
  it('maps disable and disableSnapshot to skip, and keeps delay', () => {
    expect(parseCaptureParameters({ chromatic: { disable: true } })).toEqual({
      ok: true,
      parameters: { delay: null, skip: true },
    });
    expect(parseCaptureParameters({ chromatic: { disableSnapshot: true, delay: 600 } })).toEqual({
      ok: true,
      parameters: { delay: null, skip: true },
    });
    expect(parseCaptureParameters({ chromatic: { disable: false, delay: 600 } })).toEqual({
      ok: true,
      parameters: { delay: 600, skip: false },
    });
  });

  it('caps a longer chromatic delay at Chromatic’s own time limit', () => {
    expect(parseCaptureParameters({ chromatic: { delay: 12_000 } })).toMatchObject({
      parameters: { delay: 12_000 },
    });
    expect(parseCaptureParameters({ chromatic: { delay: 60_000 } })).toMatchObject({
      parameters: { delay: 15_000 },
    });
  });

  it('ignores Chromatic keys targus does not use', () => {
    expect(parseCaptureParameters({ chromatic: { pauseAnimationAtEnd: false } })).toEqual(defaults);
  });

  it('rejects a known Chromatic key with a bad value, naming it', () => {
    for (const chromatic of [{ delay: -1 }, { delay: '600' }, { disable: 1 }]) {
      const parsed = parseCaptureParameters({ chromatic });
      expect(parsed.ok ? '' : parsed.message).toMatch(/^invalid parameters\.chromatic: \w+/);
    }
    const root = parseCaptureParameters({ chromatic: 'yes' });
    expect(root.ok ? '' : root.message).toBe(
      'invalid parameters.chromatic: Invalid input: expected object, received string',
    );
  });
});

describe('parseCaptureParameters modes', () => {
  it('reads modes from parameters.chromatic and parameters.targus', () => {
    const modes = { light: { theme: 'light' }, dark: { theme: 'dark', viewport: 390 } };
    const expected = [
      { name: 'light', globals: { theme: 'light' }, viewport: null },
      { name: 'dark', globals: { theme: 'dark' }, viewport: { width: 390, height: null } },
    ];
    expect(parseCaptureParameters({ chromatic: { modes } })).toEqual({
      ok: true,
      parameters: { delay: null, skip: false, modes: expected },
    });
    expect(parseCaptureParameters({ targus: { modes, delay: 5 } })).toEqual({
      ok: true,
      parameters: { delay: 5, skip: false, modes: expected },
    });
    const bad = parseCaptureParameters({ targus: { modes: { phone: { viewport: 'iphone' } } } });
    expect(bad.ok ? '' : bad.message).toMatch(
      /^invalid parameters\.targus: modes\.phone\.viewport: "iphone" is neither/,
    );
  });

  it('resolves viewports by name, and turns Chromatic’s older viewports into modes', () => {
    const viewports = { small: { styles: { width: '360px', height: '640px' } } };
    const modes = { small: { viewport: 'small' }, tablet: { viewport: 'tablet' } };
    const expected = [
      { name: 'small', globals: {}, viewport: { width: 360, height: 640 } },
      { name: 'tablet', globals: {}, viewport: { width: 834, height: 1112 } },
    ];
    expect(parseCaptureParameters({ chromatic: { modes }, viewports })).toMatchObject({
      parameters: { modes: expected },
    });
    expect(parseCaptureParameters({ targus: { modes }, viewports })).toMatchObject({
      parameters: { modes: expected },
    });
    expect(parseCaptureParameters({ chromatic: { viewports: [320, 1200] } })).toMatchObject({
      parameters: {
        modes: [
          { name: '320px', globals: {}, viewport: { width: 320, height: null } },
          { name: '1200px', globals: {}, viewport: { width: 1200, height: null } },
        ],
      },
    });
    expect(parseCaptureParameters({ chromatic: { viewports: [] } })).toEqual(defaults);
  });
});

describe('parseCaptureParameters with a parameter set in both', () => {
  it('does not look at a chromatic parameter that targus replaces', () => {
    const chromatic = { delay: -1, modes: { a: { viewport: 'nope' } }, diffThreshold: 0.2 };
    const targus = { delay: 500, modes: { dark: { theme: 'dark' } } };
    expect(parseCaptureParameters({ targus, chromatic })).toEqual({
      ok: true,
      parameters: {
        delay: 500,
        skip: false,
        modes: [{ name: 'dark', globals: { theme: 'dark' }, viewport: null }],
        diffThreshold: 0.2,
      },
    });
  });

  it('takes no modes in targus for no modes at all, whatever chromatic has', () => {
    for (const chromatic of [{ modes: { dark: { theme: 'dark' } } }, { viewports: [320] }]) {
      expect(parseCaptureParameters({ targus: { modes: {} }, chromatic })).toEqual(defaults);
    }
  });

  it('reads how the story is diffed from either, targus first', () => {
    const diff = { diffThreshold: 0.02, diffIncludeAntiAliasing: true };
    for (const raw of [{ chromatic: diff }, { targus: diff }]) {
      expect(parseCaptureParameters(raw)).toMatchObject({ ok: true, parameters: diff });
    }
    expect(parseCaptureParameters({ targus: { diffThreshold: 0 }, chromatic: diff })).toMatchObject(
      { parameters: { diffThreshold: 0, diffIncludeAntiAliasing: true } },
    );
    expect(parseCaptureParameters({ targus: { diffThreshold: 1.1 } }).ok).toBe(false);
  });
});

describe('unsupportedChromaticKeys', () => {
  it('names the keys that ask for something targus does not do', () => {
    expect(
      unsupportedChromaticKeys({
        delay: 5,
        cropToViewport: true,
        forcedColors: 'active',
        pauseAnimationAtEnd: false,
      }),
    ).toEqual(['cropToViewport', 'forcedColors', 'pauseAnimationAtEnd']);
  });

  it('is quiet about unset keys, what a web capture does anyway, and no parameters', () => {
    expect(
      unsupportedChromaticKeys({
        cropToViewport: false,
        pauseAnimationAtEnd: true,
        prefersReducedMotion: 'reduce',
        forcedColors: null,
      }),
    ).toEqual([]);
    expect(unsupportedChromaticKeys(undefined)).toEqual([]);
    expect(unsupportedChromaticKeys('yes')).toEqual([]);
  });
});

describe('fullHeight', () => {
  it('is read from targus, else from what Chromatic calls cropToViewport', () => {
    const crop = { cropToViewport: true };
    expect(parseCaptureParameters({ chromatic: crop })).toMatchObject({
      parameters: { fullHeight: false },
    });
    expect(parseCaptureParameters({ targus: { fullHeight: true }, chromatic: crop })).toMatchObject(
      { parameters: { fullHeight: true } },
    );
    expect(parseCaptureParameters({ targus: { fullHeight: false } })).toMatchObject({
      parameters: { fullHeight: false },
    });
  });

  it('is an error when it is no boolean', () => {
    const parsed = parseCaptureParameters({ targus: { fullHeight: 'no' } });
    expect(parsed.ok ? '' : parsed.message).toMatch(/fullHeight/);
  });
});
