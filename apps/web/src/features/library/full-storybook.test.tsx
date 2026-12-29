import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from '../../api-client/index.ts';
import { project, publishedStorybook } from '../../test/fixtures.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { liveFrame } from '../../test/preview.ts';
import { renderApp } from '../../test/render.tsx';

const { sha } = publishedStorybook;
const page = `/projects/${project.id}/storybook?story=button--secondary&branch=main&sha=${sha}`;

beforeEach(() => {
  apiState.features.publishedStorybook = true;
  apiState.storybook = publishedStorybook;
});

const wholeFrame = () => screen.findByTitle<HTMLIFrameElement>('Storybook of main');

describe('the whole Storybook', () => {
  it('opens from the live story as a page of ours, never by the address of a file', async () => {
    const { router } = renderApp(
      `/projects/${project.id}/library?story=button--secondary&view=interactive`,
    );
    await liveFrame();
    for (const link of screen.getAllByRole('link')) {
      expect(link.getAttribute('href')).not.toContain('/api/');
    }

    fireEvent.click(screen.getByRole('link', { name: 'Open full Storybook' }));

    const frame = await wholeFrame();
    expect(router.state.location.pathname).toBe(`/projects/${project.id}/storybook`);
    expect(frame).toHaveAttribute(
      'src',
      '/api/storybook-files/link-1/index.html?path=%2Fstory%2Fbutton--secondary',
    );
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      `Storybook of main at ${sha.slice(0, 7)}`,
    );
  });

  it('goes back to the live story, and has the window to itself until then', async () => {
    renderApp(page);
    await wholeFrame();
    expect(document.querySelector('.top-bar')).toHaveAttribute('inert');

    fireEvent.click(screen.getByRole('link', { name: 'Back to library' }));

    expect(await liveFrame()).toHaveAttribute('title', 'Button : Secondary, live');
    expect(document.querySelector('[inert]')).toBeNull();
  });

  it('opens on a page of docs as such, and without a story on its first', async () => {
    const { unmount } = renderApp(page.replace('button--secondary', 'forms-card--docs'));
    expect((await wholeFrame()).src).toMatch(/\?path=%2Fdocs%2Fforms-card--docs$/);
    unmount();

    renderApp(page.replace('story=button--secondary&', ''));
    expect((await wholeFrame()).src).toMatch(/index\.html\?$/);
  });
});

describe('the whole Storybook, by an address that names none', () => {
  it('is that of the default branch', async () => {
    renderApp(`/projects/${project.id}/storybook`);

    await wholeFrame();
    expect(apiState.storybookQueries).toEqual(['?branch=main']);
  });

  it('names that branch when nothing is published there', async () => {
    apiState.storybook = null;
    renderApp(`/projects/${project.id}/storybook`);

    expect(await screen.findByText(/No Storybook is published for/)).toHaveTextContent(
      'No Storybook is published for main yet.',
    );
  });

  it('says so when there is no such project, or its name cannot be read', async () => {
    const { unmount } = renderApp('/projects/unknown/storybook');
    expect(await screen.findByRole('alert')).toHaveTextContent(/No project with this id/);
    unmount();

    server.use(http.get('*/api/projects', () => apiError(500, 'internal', 'Broken')));
    renderApp(`/projects/${project.id}/storybook`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Broken');
    expect(apiState.storybookQueries).toEqual([]);
  });
});

describe('the way back from the whole Storybook', () => {
  it('is to the captures it was opened from, though it was published for another branch', async () => {
    apiState.storybook = { ...publishedStorybook, branch: 'next' };
    const { router } = renderApp(`/projects/${project.id}/library?story=button--secondary`);
    fireEvent.click(await screen.findByRole('button', { name: 'Interactive' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Open full Storybook' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Back to library' }));

    await liveFrame();
    expect(router.state.location.search).toEqual({
      story: 'button--secondary',
      sha,
      view: 'interactive',
    });
  });
});

describe('the whole Storybook that cannot be shown', () => {
  it('is no page while the feature is off', async () => {
    apiState.features.publishedStorybook = false;
    renderApp(page);

    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
    expect(apiState.storybookQueries).toEqual([]);
  });

  it('says so when there is none, or when asking fails', async () => {
    apiState.storybook = null;
    const { unmount } = renderApp(page);
    expect(await screen.findByText(/No Storybook is published for/)).toHaveTextContent('main');
    unmount();
    const { unmount: leave } = renderApp(`/projects/${project.id}/storybook?sha=${sha}`);
    expect(await screen.findByText(/No Storybook is published for this commit/)).toBeVisible();
    leave();

    server.use(
      http.get('*/api/projects/:projectId/storybook', () => apiError(500, 'internal', 'Broken')),
    );
    renderApp(page);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Could not load the published Storybook.*Broken/,
    );
  });
});

describe('the link of the whole Storybook', () => {
  const expiresAt = Date.parse(publishedStorybook.expiresAt);

  it.each([
    { hours: 4, renewed: false },
    { hours: 1.5, renewed: true },
  ])('$hours hours before it expires: renewed is $renewed', async ({ hours, renewed }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(expiresAt - 8 * 3_600_000);
      const { queryClient } = renderApp(page);
      const frame = await wholeFrame();
      apiState.storybook = {
        ...publishedStorybook,
        baseUrl: '/api/storybook-files/link-2/',
        expiresAt: new Date(expiresAt + 4 * 3_600_000).toISOString(),
      };
      vi.setSystemTime(expiresAt - hours * 3_600_000);
      await act(() => queryClient.invalidateQueries({ queryKey: queryKeys.projects }));
      await waitFor(() => {
        expect(apiState.storybookQueries).toHaveLength(2);
      });

      const now = await wholeFrame();
      expect(now === frame).toBe(!renewed);
      expect(now.src).toContain(renewed ? '/link-2/' : '/link-1/');
    } finally {
      vi.useRealTimers();
    }
  });
});
