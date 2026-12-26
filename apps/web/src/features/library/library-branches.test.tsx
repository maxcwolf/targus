import type { GetLibraryResponse } from '@targus/core/browser';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  capturedLibrary,
  initialLibrary,
  mainBuild,
  prBuild,
  project,
} from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

// Any branch and any build in the library: the pickers, the addresses, and what they say.

const library = `/projects/${project.id}/library`;
const { branch } = prBuild;
const ofBranch = String(new URLSearchParams({ branch }));

beforeEach(() => {
  apiState.libraryByQuery = {
    [ofBranch]: capturedLibrary(),
    [`build=${prBuild.id}`]: capturedLibrary(),
  };
});

async function pick(label: string, option: string | RegExp): Promise<void> {
  const select = await screen.findByRole('combobox', { name: label });
  const wanted = await within(select).findByRole<HTMLOptionElement>('option', { name: option });
  fireEvent.change(select, { target: { value: wanted.value } });
}

const optionsOf = (label: string): (string | null)[] =>
  [...screen.getByRole<HTMLSelectElement>('combobox', { name: label }).options].map(
    ({ textContent }) => textContent,
  );

const header = () => document.querySelector('.library-header');

describe('the branch picker', () => {
  it('goes to what the newest build of a branch captured, and says that it is not accepted', async () => {
    const { router } = renderApp(library);
    await screen.findByRole('heading', { name: 'Library' });
    expect(optionsOf('Branch')).toEqual(['main', branch]);
    expect(header()).toHaveTextContent('Accepted pictures·as ofBuild 10onmain');

    await pick('Branch', branch);

    expect(await screen.findByRole('link', { name: 'Build 12' })).toBeInTheDocument();
    expect(header()).toHaveTextContent(`2 stories·1 changed·As captured·Build 12on${branch}`);
    expect(screen.getByRole('link', { name: '1 changed' })).toHaveAttribute(
      'href',
      `/builds/${prBuild.id}?filter=changed`,
    );
    expect(router.state.location.search).toEqual({ branch });
    expect(screen.getByRole('link', { name: 'Button : Primary, Changed' })).toHaveAttribute(
      'href',
      `${library}?story=button--primary&${ofBranch}`,
    );
  });

  it('keeps the story that is open, and goes back to what is accepted', async () => {
    const { router } = renderApp(`${library}?story=card--default&${ofBranch}&sha=${prBuild.sha}`);
    await screen.findByRole('heading', { name: 'Forms/Card : Default' });

    await pick('Branch', 'main');

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ story: 'card--default' });
    });
    expect(await screen.findByRole('link', { name: 'Build 10' })).toBeInTheDocument();
  });
});

describe('the branch picker of an address', () => {
  it('shows what is accepted when that names the default branch', async () => {
    renderApp(`${library}?branch=main`);

    expect(await screen.findByRole('link', { name: 'Build 10' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveValue('main');
    // Asked only once it is known which branch that is, or its newest captures flash by.
    expect(apiState.libraryQueries).toEqual(['']);
  });

  it('leaves the platform and target of a build behind, which nobody picked', async () => {
    const ipad = { ...capturedLibrary(), target: 'ipad', targets: ['', 'ipad'] };
    apiState.libraryByQuery = { [`build=${prBuild.id}`]: ipad };
    const { router } = renderApp(`${library}?build=${prBuild.id}`);
    await screen.findByRole('link', { name: 'Build 12' });

    await pick('Branch', 'main');

    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
  });

  it('lists a branch that is too old for the list while it is on screen', async () => {
    const old = capturedLibrary();
    apiState.libraryByQuery = { 'branch=old': { ...old, branches: ['main'] } };
    renderApp(`${library}?branch=old`);

    await screen.findByRole('heading', { name: 'Library' });
    expect(optionsOf('Branch')).toEqual(['main', 'old']);
    expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveValue('old');
  });
});

describe('the build picker', () => {
  it('lists the builds of the default branch, and opens one of them', async () => {
    const captures = { ...capturedLibrary(), build: mainBuild, builds: [mainBuild] };
    apiState.library = { ...initialLibrary(), builds: [mainBuild] };
    apiState.libraryByQuery = { [`build=${mainBuild.id}`]: captures };
    const { router } = renderApp(`${library}?story=card--default&platform=ios&sha=${prBuild.sha}`);
    await screen.findByRole('heading', { name: 'Forms/Card : Default' });
    expect(optionsOf('Build')).toEqual(['Accepted', expect.stringMatching(/^Build 11 · 1234567/)]);

    await pick('Build', /^Build 11/);

    // The Storybook of another commit does not come along.
    expect(await screen.findByRole('link', { name: 'Build 11' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ story: 'card--default', build: mainBuild.id });

    await pick('Build', 'Accepted');
    expect(await screen.findByRole('link', { name: 'Build 10' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ story: 'card--default', platform: 'ios' });
  });

  it('goes from a build to the newest one of its branch, on the same platform', async () => {
    const newer = { ...prBuild, id: 'build-13', number: 13 };
    const old = { ...capturedLibrary(), builds: [newer, prBuild] };
    apiState.libraryByQuery = { [`build=${prBuild.id}`]: old };
    const { router } = renderApp(`${library}?build=${prBuild.id}`);
    await screen.findByRole('link', { name: 'Build 12' });
    expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveValue(branch);
    expect(screen.getByRole('combobox', { name: 'Build' })).toHaveValue(prBuild.id);
    expect(optionsOf('Build')).toEqual([
      expect.stringMatching(/^Build 13 \(newest\) · abcdef1/),
      expect.stringMatching(/^Build 12 · abcdef1/),
    ]);

    await pick('Build', /newest/);

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ platform: 'ios', branch });
    });
  });

  it('names a build that is not among the newest of its branch', async () => {
    renderApp(`${library}?build=${prBuild.id}`);

    await screen.findByRole('link', { name: 'Build 12' });
    expect(optionsOf('Build')).toEqual([
      'Newest build',
      expect.stringMatching(/^Build 12 · abcdef1/),
    ]);
  });

  it('names the only build of a branch, once', async () => {
    apiState.libraryByQuery = { [ofBranch]: { ...capturedLibrary(), builds: [prBuild] } };
    renderApp(`${library}?${ofBranch}`);

    await screen.findByRole('link', { name: 'Build 12' });
    expect(optionsOf('Build')).toEqual([expect.stringMatching(/^Build 12 \(newest\) · abcdef1/)]);
  });
});

describe('the targets of a platform', () => {
  it('are picked beside the platforms, and leave with the platform', async () => {
    const targets = ['', 'ipad'];
    const platforms: GetLibraryResponse['platforms'] = ['ios', 'web'];
    apiState.library = { ...initialLibrary(), platforms, targets };
    apiState.libraryByQuery = { 'target=ipad': { ...apiState.library, target: 'ipad' } };
    const { router } = renderApp(library);

    const switcher = await screen.findByRole('group', { name: 'Target' });
    expect(switcher).toHaveTextContent('Standardipad');
    fireEvent.click(within(switcher).getByText('ipad'));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ target: 'ipad' });
    });

    fireEvent.click(screen.getByText('Web'));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ platform: 'web' });
    });
  });
});
