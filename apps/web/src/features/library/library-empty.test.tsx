import type { GetLibraryResponse } from '@targus/core/browser';
import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { capturedLibrary, initialLibrary, prBuild, project } from '../../test/fixtures.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

// A branch, a build or a target without captures: why there are none, and the way to some.

const library = `/projects/${project.id}/library`;

describe('a build that shows nothing', () => {
  it('is not found, with the way to the library', async () => {
    server.use(
      http.get('*/api/projects/:projectId/library', () => apiError(404, 'not_found', 'no build')),
    );
    renderApp(`${library}?build=gone`);

    expect(await screen.findByText('This build is not there')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See what is accepted on main' })).toHaveAttribute(
      'href',
      library,
    );
  });

  it.each([
    { status: 'in_progress', title: 'Build 12 is still running' },
    { status: 'failed', title: 'Build 12 has no captures' },
  ] as const)('says that a build is $status', async ({ status, title }) => {
    const build = { ...prBuild, status };
    apiState.libraryByQuery = {
      [`build=${build.id}`]: { ...capturedLibrary(), build, stories: [] },
    };
    renderApp(`${library}?build=${build.id}`);

    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the build' })).toHaveAttribute(
      'href',
      `/builds/${build.id}`,
    );
  });

  it('leads to the platform that the branch does have, with the story', async () => {
    const platforms: GetLibraryResponse['platforms'] = ['web'];
    const nothing = { ...capturedLibrary(), build: null, stories: [], targets: [], platforms };
    apiState.libraryByQuery = { 'platform=ios&branch=next': nothing };
    renderApp(`${library}?story=card--default&platform=ios&branch=next`);

    expect(await screen.findByText('No finished iOS build on next')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Platform' })).toHaveTextContent('iOSWeb');
    expect(screen.getByRole('link', { name: 'See its Web captures' })).toHaveAttribute(
      'href',
      `${library}?story=card--default&platform=web&branch=next`,
    );
  });

  it('leads to the targets that the platform does have', async () => {
    const empty = { ...initialLibrary(), build: null, stories: [], targets: ['', 'dark'] };
    apiState.libraryByQuery = { 'target=ipad': { ...empty, target: 'ipad' } };
    renderApp(`${library}?target=ipad`);

    expect(await screen.findByText('No accepted iOS (ipad) build yet')).toBeInTheDocument();
    const [standard, dark] = screen.getAllByRole('link', { name: /^See its/ });
    expect(standard).toHaveTextContent('See its iOS captures');
    expect(standard).toHaveAttribute('href', `${library}?platform=ios`);
    expect(dark).toHaveAttribute('href', `${library}?platform=ios&target=dark`);
  });
});

describe('an old build', () => {
  const build = { ...prBuild, prunedAt: '2026-11-02T12:00:00.000Z' };

  it('says why it shows only what changed in it', async () => {
    apiState.libraryByQuery = { [`build=${build.id}`]: { ...capturedLibrary(), build } };
    renderApp(`${library}?build=${build.id}`);

    const notice = await screen.findByText('Build 12 is old');
    expect(notice.parentElement).toHaveTextContent('its unchanged stories are no longer kept');
  });

  it('says why it shows nothing', async () => {
    const nothing = { ...capturedLibrary(), build, stories: [] };
    apiState.libraryByQuery = { [`build=${build.id}`]: nothing };
    renderApp(`${library}?build=${build.id}`);

    expect(await screen.findByText('Build 12 has no captures')).toBeInTheDocument();
    expect(screen.getByText(/its unchanged stories are no longer kept/)).toBeInTheDocument();
  });
});

describe('a build that is still running', () => {
  beforeEach(() => {
    // Just after it was opened: the page stops waiting for one that never ends.
    const now = Date.parse(prBuild.createdAt);
    vi.useFakeTimers({ now, toFake: ['Date', 'setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows its stories as soon as it is done', async () => {
    const build = { ...prBuild, status: 'in_progress' } as const;
    let isDone = false;
    server.use(
      http.get('*/api/projects/:projectId/library', () =>
        HttpResponse.json(
          isDone ? capturedLibrary() : { ...capturedLibrary(), build, stories: [] },
        ),
      ),
    );
    renderApp(`${library}?build=${build.id}`);
    await vi.waitFor(() => {
      expect(screen.getByText('Build 12 is still running')).toBeInTheDocument();
    });

    isDone = true;
    await act(() => vi.advanceTimersByTimeAsync(60_000));

    expect(
      await screen.findByRole('link', { name: 'Button : Primary, Changed' }),
    ).toBeInTheDocument();
  });
});
