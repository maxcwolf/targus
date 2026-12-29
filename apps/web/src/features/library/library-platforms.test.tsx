import type { GetLibraryResponse, Platform } from '@targus/core/browser';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hash, initialLibrary, libraryStory, project } from '../../test/fixtures.ts';
import { mediaQuery } from '../../test/media.ts';
import { apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

const library = `/projects/${project.id}/library`;

afterEach(() => {
  vi.restoreAllMocks();
});

/** A project with an iOS and a web library; the web one holds a single story. */
function twoPlatforms(): void {
  const ios = initialLibrary();
  const platforms: GetLibraryResponse['platforms'] = ['ios', 'web'];
  apiState.library = { ...ios, platforms };
  const build = ios.build === null ? null : { ...ios.build, id: 'build-20', number: 20 };
  apiState.libraryByPlatform = {
    web: {
      ...ios,
      platform: 'web',
      platforms,
      build: build && { ...build, platform: 'web', device: 'Chromium', pixelRatio: 1 },
      stories: [
        libraryStory({
          storyId: 'button--primary',
          title: 'Button',
          name: 'Primary',
          imageHash: hash('9'),
        }),
      ],
    },
  };
}

/** Picks a platform in the switch beside the title. */
async function switchTo(label: string): Promise<void> {
  const platforms = await screen.findByLabelText('Platform');
  fireEvent.click(within(platforms).getByText(label));
}

describe('LibraryPage platforms', () => {
  it('shows the first one when the address asks for one that is none', async () => {
    twoPlatforms();
    renderApp(`${library}?platform=windows`);

    const platforms = await screen.findByLabelText('Platform');
    expect(within(platforms).getByRole('button', { pressed: true })).toHaveTextContent('iOS');
  });

  it('has no platform switch when only one platform has a library', async () => {
    renderApp(library);

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Platform')).not.toBeInTheDocument();
    expect(document.querySelector('.library-header')).toHaveTextContent('iOS · iPhone 16');
  });

  it('switches to another platform and keeps it in every story link', async () => {
    twoPlatforms();
    const { router } = renderApp(library);

    await switchTo('Web');

    expect(await screen.findByRole('link', { name: 'Build 20' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ platform: 'web' });
    expect(document.querySelector('.library-header')).toHaveTextContent('Web · Chromium');
    const card = screen.getByRole('link', { name: 'Button : Primary' });
    expect(card).toHaveAttribute('href', `${library}?story=button--primary&platform=web`);
    const sidebar = screen.getByRole('navigation', { name: 'Library stories' });
    expect(within(sidebar).getByRole('link', { name: 'All stories' })).toHaveAttribute(
      'href',
      `${library}?platform=web`,
    );
  });
});

describe('a library on a phone', () => {
  it('has its platforms in a list beside the branch, and the zoom in a menu', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((media) => mediaQuery(media, true));
    twoPlatforms();
    const { router } = renderApp(`${library}?story=button--primary`);

    const platform = await screen.findByRole('combobox', { name: 'Platform' });
    fireEvent.change(platform, { target: { value: 'web' } });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ story: 'button--primary', platform: 'web' });
    });
    fireEvent.change(platform, { target: { value: 'ios' } });

    const strip = (): Element | null => document.querySelector('.captures');
    fireEvent.click(await screen.findByRole('button', { name: 'Zoom and frame' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: '100%' }));
    expect(strip()).toHaveClass('actual');
    expect(document.querySelector('.device')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Hide' }));
    expect(document.querySelector('.device')).not.toBeInTheDocument();
  });
});

describe('the pictures of the overview', () => {
  it('have the round corners of a phone only when they are of one', async () => {
    twoPlatforms();
    const { stories } = apiState.library;
    apiState.library = {
      ...apiState.library,
      // The second is of an iPad.
      stories: stories.map((story, index) => (index === 1 ? { ...story, height: 1600 } : story)),
    };
    renderApp(library);

    const isRound = (name: string): boolean | undefined =>
      screen.getByRole('link', { name }).querySelector('.story-thumb')?.classList.contains('phone');
    await screen.findByRole('link', { name: 'Button : Primary' });
    expect(isRound('Button : Primary')).toBe(true);
    expect(isRound('Button : Secondary')).toBe(false);

    await switchTo('Web');
    await screen.findByRole('link', { name: 'Build 20' });
    expect(isRound('Button : Primary')).toBe(false);
  });
});

describe('LibraryPage on another platform', () => {
  it('keeps the open story when switching, and Escape keeps the platform', async () => {
    twoPlatforms();
    const { router } = renderApp(`${library}?story=button--primary`);

    await switchTo('Web');
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Button : Primary' })).toHaveAttribute(
        'src',
        `/api/images/${hash('9')}`,
      );
    });
    expect(router.state.location.search).toEqual({ story: 'button--primary', platform: 'web' });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByRole('link', { name: 'Button : Primary' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ platform: 'web' });
  });
});

/** A library with nothing accepted in it yet. */
const empty = { targets: [], build: null, stories: [] };

describe('LibraryPage switching platform', () => {
  it('keeps the search, and the page while the other platform loads', async () => {
    twoPlatforms();
    server.use(
      http.get('*/api/projects/:projectId/library', async ({ request }) => {
        // Falls through to the usual answer, only later.
        if (request.url.includes('platform=web')) await delay(200);
      }),
    );
    renderApp(library);
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'primary' } });

    await switchTo('Web');

    await waitFor(() => {
      expect(document.querySelector('.library-main')).toHaveClass('stale');
    });
    expect(screen.getByRole('link', { name: 'Build 10' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Build 20' })).toBeInTheDocument();
    expect(document.querySelector('.library-main')).not.toHaveClass('stale');
    expect(screen.getByRole('searchbox')).toHaveValue('primary');
  });

  it('shows every story of the other platform when it lacks the one that was open', async () => {
    twoPlatforms();
    renderApp(`${library}?story=card--default`);
    await screen.findByRole('heading', { name: 'Forms/Card : Default' });

    await switchTo('Web');

    expect(await screen.findByText('This story is not in the Web library.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Button : Primary' })).toBeInTheDocument();
    expect(screen.queryByText('Back to projects')).not.toBeInTheDocument();
    // The way back is still the same story.
    await switchTo('iOS');
    expect(await screen.findByRole('heading', { name: 'Forms/Card : Default' })).toBeVisible();
  });

  it('names the platform when it has no accepted build yet', async () => {
    const platforms: Platform[] = ['ios', 'web'];
    apiState.libraryByPlatform = {
      android: { ...initialLibrary(), ...empty, platform: 'android', platforms },
    };
    renderApp(`${library}?platform=android`);

    expect(await screen.findByText('No accepted Android build yet')).toBeInTheDocument();
    expect(screen.getByLabelText('Platform')).toHaveTextContent('iOSAndroidWeb');
    // A mistyped default branch looks just like this.
    expect(screen.getByRole('link', { name: "project's settings" })).toHaveAttribute(
      'href',
      '/projects/project-1/settings',
    );
  });
});

describe('StoryPage on several platforms', () => {
  it('shows the story of the other platforms too, linked to their libraries', async () => {
    twoPlatforms();
    renderApp(`${library}?story=button--primary`);

    const other = await screen.findByRole('link', { name: 'Web · Default' });
    expect(other).toHaveAttribute('href', `${library}?story=button--primary&platform=web`);
    expect(screen.getByRole('img', { name: 'Button : Primary on Web' })).toHaveAttribute(
      'src',
      `/api/images/${hash('9')}`,
    );
  });

  it('draws a frame around a device only', async () => {
    twoPlatforms();
    renderApp(`${library}?story=button--primary`);
    await screen.findByRole('link', { name: 'Web · Default' });

    const framed = [...document.querySelectorAll('.capture')].map(
      (capture) => capture.querySelector('.device') !== null,
    );
    expect(framed).toEqual([true, false]);
  });

  it('has no frame to offer when nothing on screen is of a device', async () => {
    twoPlatforms();
    apiState.library = { ...apiState.library, stories: [] };
    renderApp(`${library}?story=button--primary&platform=web`);

    await screen.findByRole('heading', { name: 'Button : Primary' });
    expect(screen.queryByText('Frame')).not.toBeInTheDocument();
  });
});
