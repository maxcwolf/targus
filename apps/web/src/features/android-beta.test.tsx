import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { project } from '../test/fixtures.ts';
import { apiState } from '../test/msw.ts';
import { renderApp } from '../test/render.tsx';

// Android captures are beta, which every page that names the platform of a build says beside it.

beforeEach(() => {
  apiState.builds = apiState.builds.map((build) =>
    build.id === 'build-12' ? { ...build, platform: 'android', device: 'Pixel 7' } : build,
  );
});

describe('the beta of Android', () => {
  it('shows in the list of builds, on the Android ones only', async () => {
    renderApp(`/projects/${project.id}`);

    const rows = (await screen.findAllByRole('listitem')).filter((row) =>
      row.classList.contains('build-row'),
    );
    expect(rows.map((row) => within(row).queryByText('Beta') !== null)).toEqual([true, false]);
  });

  it('shows beside the device of a build', async () => {
    renderApp('/builds/build-12');

    expect(await screen.findByText('Beta')).toBeInTheDocument();
    expect(screen.getByText('Beta').parentElement).toHaveTextContent('Android · Pixel 7');
  });

  it('shows in the library', async () => {
    const { build, ...library } = apiState.library;
    apiState.library = {
      ...library,
      platform: 'android',
      platforms: ['android'],
      build: build && { ...build, platform: 'android', device: 'Pixel 7' },
    };
    renderApp(`/projects/${project.id}/library`);

    expect(await screen.findByText('Beta')).toBeInTheDocument();
    expect(document.querySelector('.library-header')).toHaveTextContent(/Android · Pixel 7.*Beta/);
  });
});
