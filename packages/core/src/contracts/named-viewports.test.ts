import { describe, expect, it } from 'vitest';

import { withNamedViewports } from './named-viewports.ts';

const options = {
  small: { name: 'Small', styles: { width: '360px', height: '640px' } },
  wide: { name: 'Wide', styles: { width: '1440px', height: '100%' } },
  odd: { name: 'No styles' },
};

function viewportOf(viewport: unknown, viewports: unknown = options): unknown {
  const raw = withNamedViewports(
    { delay: 5, modes: { m: { theme: 'dark', viewport } } },
    viewports,
  );
  expect(raw).toMatchObject({ delay: 5, modes: { m: { theme: 'dark' } } });
  return (raw as { modes: { m: { viewport: unknown } } }).modes.m.viewport;
}

describe('withNamedViewports', () => {
  it('replaces a name with the size the Storybook gives it', () => {
    expect(viewportOf('small')).toEqual({ width: '360px', height: '640px' });
    expect(viewportOf('wide')).toEqual({ width: '1440px' });
  });

  it('knows Storybook’s own viewports when the project configures none', () => {
    expect(viewportOf('mobile1', undefined)).toEqual({ width: '320px', height: '568px' });
    expect(viewportOf('responsive', null)).toBeUndefined();
  });

  it('leaves sizes, unknown names and names without a size alone', () => {
    expect(viewportOf(390)).toBe(390);
    expect(viewportOf('600px')).toBe('600px');
    expect(viewportOf('nope')).toBe('nope');
    expect(viewportOf('odd')).toBe('odd');
  });

  it('leaves parameters without modes, or with malformed ones, as they are', () => {
    for (const raw of [undefined, null, 'x', { delay: 5 }, { modes: { m: 'dark' } }]) {
      expect(withNamedViewports(raw, options)).toBe(raw);
    }
    const plain = { modes: { m: { theme: 'dark' } } };
    expect(withNamedViewports(plain, options)).toEqual(plain);
  });
});
