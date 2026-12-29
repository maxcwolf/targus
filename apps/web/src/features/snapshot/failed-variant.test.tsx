import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

it('says that a variant was not captured because the story failed in another one', async () => {
  apiState.snapshots = apiState.snapshots.map((snapshot) =>
    snapshot.id === 'snap-removed'
      ? { ...snapshot, state: 'skipped', error: 'no theme' }
      : snapshot,
  );
  renderApp('/builds/build-12/snapshots/snap-removed?filter=skipped');

  expect(await screen.findByText(/failed to render in another variant/)).toBeInTheDocument();
  expect(screen.getByText('no theme')).toBeInTheDocument();
});
