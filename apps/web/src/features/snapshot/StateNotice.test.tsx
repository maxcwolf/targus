import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { StateNotice } from './StateNotice.tsx';

function show(change: object, notMeasured: string | null = null): void {
  const story = apiState.snapshots.find(({ id }) => id === 'snap-new');
  if (!story) throw new Error('expected a snapshot');
  const build = { platform: 'ios', pixelRatio: 3, notMeasured } as const;
  render(<StateNotice build={build} snapshot={{ ...story, ...change }} />);
}

describe('what the picture does not show', () => {
  it.each([
    [
      { reason: 'inner', hidden: 920 },
      /not in the picture \(920 pt\): something in it has a fixed/,
    ],
    [{ reason: 'modal', hidden: 48 }, /not in the picture \(48 pt\): a native Modal is open/],
    [{ reason: 'limit', hidden: 3000 }, /The picture stops at 4743 pt\.$/],
    [{ reason: 'screen', hidden: 700 }, /^Only the first screen of .* \(700 pt more\)/],
  ] as const)('is said: %o', (clipped, text) => {
    show({ clipped, height: 14_229 });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('is said of every picture of a build that could not measure the app', () => {
    show({}, 'update @targus/react-native');

    expect(screen.getByText(/its end is cut off/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'long screens' })).toBeInTheDocument();
  });

  it('is not said of a picture that such a build did not take', () => {
    show({ state: 'skipped', height: null }, 'update @targus/react-native');

    expect(screen.queryByText(/its end is cut off/)).not.toBeInTheDocument();
  });

  it('is said of the baseline of a story the build left out, whose height is not known', () => {
    show({ state: 'skipped', height: null, clipped: { reason: 'limit', hidden: 3000 } });

    expect(screen.getByText(/The picture stops before its end\.$/)).toBeInTheDocument();
  });
});
