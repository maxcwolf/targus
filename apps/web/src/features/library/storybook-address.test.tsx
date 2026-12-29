import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { project, publishedStorybook } from '../../test/fixtures.ts';
import { apiState, server } from '../../test/msw.ts';
import { liveFrame, say } from '../../test/preview.ts';
import { renderApp } from '../../test/render.tsx';

// Which Storybook and which story the address of the library opens.

const library = `/projects/${project.id}/library`;
const newer = 'b'.repeat(40);

beforeEach(() => {
  apiState.features.publishedStorybook = true;
  apiState.storybook = publishedStorybook;
});

describe('the Storybook an address names', () => {
  it.each([
    // The accepted build of the captures is of main too, and older than what was just published.
    ['branch=main', '?branch=main'],
    [`branch=main&sha=${newer}`, `?sha=${newer}&branch=main`],
    [`sha=${newer}`, `?sha=${newer}&branch=main`],
    ['', `?sha=${publishedStorybook.sha}&branch=main`],
  ])('is asked for as it is named: %s', async (named, asked) => {
    renderApp(`${library}?view=interactive&${named}`);

    await liveFrame();
    expect(apiState.storybookQueries).toEqual([asked]);
  });

  it.each(['1.0', '1.10', '2026', '12345678901234567890', 'true', '"x"', 'a b&c'])(
    'is that of the branch %s, whatever else the name looks like',
    async (branch) => {
      const search = new URLSearchParams({ view: 'interactive', branch }).toString();
      const { router } = renderApp(`${library}?${search}`);

      await liveFrame();
      expect(apiState.storybookQueries).toEqual([`?${String(new URLSearchParams({ branch }))}`]);
      expect(router.state.location.searchStr).toContain(String(new URLSearchParams({ branch })));
    },
  );

  it('stays the same from story to story', async () => {
    const { router } = renderApp(`${library}?view=interactive&branch=main&sha=${newer}`);
    await liveFrame();

    fireEvent.keyDown(window, { key: 'j' });

    expect(await screen.findByRole('heading', { name: 'Button : Secondary' })).toBeVisible();
    expect(router.state.location.search).toMatchObject({ branch: 'main', sha: newer });
  });
});

describe('a story in the address', () => {
  it('is found in the Storybook whatever variant is named, as that has only the one', async () => {
    renderApp(`${library}?story=button--playground~ax5`);

    expect(await liveFrame()).toHaveAttribute('title', 'Button : Playground, live');
  });

  it('is shown next to one whose title would take the page down', async () => {
    const title = 'a/'.repeat(20_000);
    server.use(
      http.get('*/api/storybook-files/:token/index.json', () =>
        HttpResponse.json({ entries: { x: { id: 'x', title, name: 'X', type: 'story' } } }),
      ),
    );
    renderApp(library);

    expect(await screen.findByRole('region', { name: 'Not captured here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Button : Primary' })).toBeInTheDocument();
  });
});

const page = `${library}?story=button--primary&view=interactive`;
const isFull = (): boolean => document.querySelector('.full-screen') !== null;

describe('the full screen of the live story', () => {
  it('covers the page, of which nothing can be reached meanwhile', async () => {
    renderApp(page);
    const frame = await liveFrame();
    const rail = screen.getByRole('navigation', { name: 'App' });

    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    await waitFor(() => {
      expect(isFull()).toBe(true);
    });
    expect(rail.closest('[inert]')).not.toBeNull();
    expect(screen.getByRole('searchbox').closest('[inert]')).not.toBeNull();
    expect(frame.closest('[inert]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Stories' }).closest('[inert]')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Leave full screen' }));
    await waitFor(() => {
      expect(isFull()).toBe(false);
    });
    expect(document.querySelector('[inert]')).toBeNull();
    expect(await liveFrame()).toBe(frame);
  });

  it('is left by Escape, which does not leave the story', async () => {
    renderApp(`${page}&full=true`);
    await liveFrame();
    expect(isFull()).toBe(true);
    fireEvent.keyDown(window, { key: 'j' });
    expect(await screen.findByRole('heading', { name: 'Button : Secondary' })).toBeVisible();
    expect(isFull()).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => {
      expect(isFull()).toBe(false);
    });
    expect(screen.getByRole('heading', { name: 'Button : Secondary' })).toBeVisible();
  });
});

describe('the way out of the full screen', () => {
  it('is to go back, and it is not gone into again after it was left', async () => {
    const { router } = renderApp(page);
    await liveFrame();
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    await waitFor(() => {
      expect(isFull()).toBe(true);
    });
    router.history.back();
    await waitFor(() => {
      expect(isFull()).toBe(false);
    });
    expect(screen.getByRole('heading', { name: 'Button : Primary' })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave full screen' }));
    await screen.findByRole('button', { name: 'Full screen' });
    router.history.back();
    await waitFor(() => {
      expect(router.state.location.search).not.toHaveProperty('full');
    });
    expect(isFull()).toBe(false);
  });

  it('is not for the captures', async () => {
    renderApp(`${library}?story=button--primary&full=true`);

    await screen.findByRole('group', { name: 'View' });
    expect(isFull()).toBe(false);
  });
});

describe('comparing', () => {
  const legacy = `${library}?story=legacy--old~dark&view=compare`;

  function publishLegacy(): void {
    const entry = { id: 'legacy--old', title: 'Legacy', name: 'Old', type: 'story' };
    server.use(
      http.get('*/api/storybook-files/:token/index.json', () =>
        HttpResponse.json({ entries: { [entry.id]: entry } }),
      ),
    );
  }

  it('says how the live story differs from the variant beside it', async () => {
    publishLegacy();
    renderApp(legacy);

    await liveFrame();
    expect(screen.getByText('Live, with your system in light mode')).toBeInTheDocument();
  });

  it('switches between the variants, and keeps the live story going', async () => {
    publishLegacy();
    const [old] = apiState.library.stories.filter(({ storyId }) => storyId === 'legacy--old');
    if (old === undefined) throw new Error('the library has no such story');
    apiState.library.stories.push({ ...old, variant: 'ax5' });
    renderApp(legacy);
    const frame = await liveFrame();
    say(frame, 'currentStoryWasSet', { storyId: 'legacy--old' });

    const variants = within(screen.getByRole('group', { name: 'Variant' }));
    fireEvent.click(variants.getByRole('button', { name: 'Text size AX5' }));

    expect(await screen.findByText('Live, without Text size AX5')).toBeInTheDocument();
    expect(await liveFrame()).toBe(frame);
  });
});
