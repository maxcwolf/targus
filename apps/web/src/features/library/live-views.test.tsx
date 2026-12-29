import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { emptyLibrary, initialLibrary, project, publishedStorybook } from '../../test/fixtures.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { liveFrame } from '../../test/preview.ts';
import { mediaQuery } from '../../test/media.ts';
import { renderApp } from '../../test/render.tsx';

const library = `/projects/${project.id}/library`;

beforeEach(() => {
  apiState.features.publishedStorybook = true;
  apiState.storybook = publishedStorybook;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A project whose Storybook is published before its first build is accepted. */
function noBuildYet(): void {
  apiState.library = emptyLibrary;
}

const viewNames = (): (string | null)[] =>
  within(screen.getByRole('group', { name: 'View' }))
    .getAllByRole('button')
    .map((view) => view.textContent);

/** jsdom loads no images, so these say at once how large they are. */
function imagesOf(width: number, height: number): void {
  class LoadedImage {
    readonly naturalWidth = width;
    readonly naturalHeight = height;
    onload: (() => void) | null = null;
    set src(_: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal('Image', LoadedImage);
}

/** The size the story gets to see. */
const screenOf = ({ style }: HTMLElement): string => `${style.width} ${style.height}`;

describe('the link to a published Storybook', () => {
  it('opens its first story, live, and says which branch and commit it is of', async () => {
    renderApp(`${library}?view=interactive&branch=feat%2Fx`);

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Button : Primary');
    expect(await liveFrame()).toHaveAttribute('title', 'Button : Primary, live');
    expect(apiState.storybookQueries).toEqual(['?branch=feat%2Fx']);
  });

  it('works before the project has an accepted build', async () => {
    noBuildYet();
    renderApp(`${library}?view=interactive&branch=main`);

    const frame = await liveFrame();
    // There is no capture to take the size of a device from, so it is a common phone's (390 by 844),
    // less its status bar and its home indicator.
    expect(screenOf(frame)).toBe('390px 763px');
    expect(screen.getByText(/has no history/)).toBeInTheDocument();
    const sidebar = screen.getByRole('navigation', { name: 'Library stories' });
    expect(within(sidebar).getByRole('link', { name: 'Playground' })).toBeInTheDocument();

    fireEvent.click(within(sidebar).getByRole('link', { name: 'All stories' }));
    expect(await screen.findByText('No accepted build yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Storybook' })).toBeInTheDocument();
  });

  it('says so when the branch has none, and shows the library', async () => {
    apiState.storybook = null;
    renderApp(`${library}?view=interactive&branch=gone`);

    expect(await screen.findByText(/No Storybook is published for/)).toHaveTextContent('gone');
    expect(screen.getByRole('link', { name: 'Button : Primary' })).toBeInTheDocument();
  });

  it('says so when it cannot be loaded, and shows the library', async () => {
    server.use(
      http.get('*/api/projects/:projectId/storybook', () => apiError(500, 'internal', 'Broken')),
    );
    renderApp(`${library}?view=interactive&branch=main`);

    expect(await screen.findByText(/Could not load the published/)).toHaveTextContent('Broken');
  });
});

describe('the views of a story', () => {
  it('are the captures alone while the feature is off, and nothing asks for a Storybook', async () => {
    apiState.features.publishedStorybook = false;
    renderApp(`${library}?story=button--primary&view=interactive`);

    await screen.findByRole('heading', { name: 'Button : Primary' });
    expect(document.querySelector('.captures')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'View' })).not.toBeInTheDocument();
    expect(apiState.storybookQueries).toEqual([]);
  });

  it('include the live one of the captured commit, and both side by side', async () => {
    renderApp(`${library}?story=button--primary`);
    await waitFor(() => {
      expect(viewNames()).toEqual(['Captures', 'Interactive', 'Compare']);
    });
    expect(apiState.storybookQueries).toEqual([`?sha=${publishedStorybook.sha}&branch=main`]);

    fireEvent.click(screen.getByRole('button', { name: 'Interactive' }));
    const frame = await liveFrame();
    expect(screen.queryByRole('img', { name: 'Button : Primary' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(await screen.findByRole('img', { name: 'Button : Primary' })).toBeInTheDocument();
    // The same preview goes on, so what was changed in it is what is compared.
    expect(await liveFrame()).toBe(frame);
    expect(screen.queryByLabelText('Viewport')).not.toBeInTheDocument();
  });

  it('say what the live one is not: the device, or the commit of the captures', async () => {
    apiState.storybook = { ...publishedStorybook, sha: 'f'.repeat(40) };
    renderApp(`${library}?story=button--primary&view=interactive`);

    await liveFrame();
    expect(screen.getByText('Web preview (react-native-web), not the device')).toBeVisible();
    expect(document.querySelector('.live-note')).toHaveTextContent(
      'Storybook of main at fffffff, the captures are of 1234567',
    );
  });
});

describe('the live view of a story', () => {
  const liveScreen = (): Element | null => document.querySelector('.live-screen');

  it('says when the reader’s system is in another mode than the capture', async () => {
    const { unmount } = renderApp(`${library}?story=button--primary&view=interactive`);
    await liveFrame();
    expect(document.querySelector('.live-note')).not.toHaveTextContent('the capture');
    unmount();

    vi.stubGlobal('matchMedia', (media: string) => mediaQuery(media, media.includes('dark')));
    renderApp(`${library}?story=button--primary&view=interactive`);
    await liveFrame();
    // Whether the story follows the system cannot be seen from here, so this promises neither.
    expect(document.querySelector('.live-note')).toHaveTextContent(
      'Live, with your system in dark mode, so it can differ from the capture',
    );
  });

  it.each([
    { library: 'has a dark variant', variant: 'dark', appearance: 'light', isDark: true },
    { library: 'has one with larger text', variant: 'dark-ax5', appearance: 'light', isDark: true },
    { library: 'is of a dark run', variant: 'default', appearance: 'dark', isDark: true },
    { library: 'has no dark capture', variant: 'ax5', appearance: 'light', isDark: false },
  ] as const)(
    'has dark bars on a dark system only when the app is known to go dark: the library $library',
    async ({ variant, appearance, isDark }) => {
      const { stories, build, ...rest } = initialLibrary();
      apiState.library = {
        ...rest,
        build: build && { ...build, appearance },
        stories: stories.map((story) =>
          story.storyId === 'legacy--old' ? { ...story, variant } : story,
        ),
      };
      renderApp(`${library}?story=button--primary&view=interactive`);
      await liveFrame();
      expect(liveScreen()?.classList.contains('goes-dark')).toBe(isDark);

      fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
      await screen.findByRole('img', { name: 'Button : Primary' });
      expect(liveScreen()?.classList.contains('goes-dark')).toBe(isDark);
    },
  );

  it('says when the Storybook lacks the story', async () => {
    renderApp(`${library}?story=card--default&view=interactive`);

    expect(
      await screen.findByText('This story is not in the published Storybook'),
    ).toBeInTheDocument();
  });
});

describe('a story that was captured taller than its screen', () => {
  it('runs in one screen of the device, and scrolls in it', async () => {
    imagesOf(1179, 10_596);
    renderApp(`${library}?story=button--primary&view=interactive`);

    const frame = await liveFrame();
    await waitFor(() => {
      expect(screen.getByLabelText('Viewport')).toHaveDisplayValue('Device (393 × 852)');
    });
    expect(screenOf(frame)).toBe('393px 759px');
  });

  it('is compared one screen at a time, or both would be slivers', async () => {
    imagesOf(1179, 10_596);
    renderApp(`${library}?story=button--primary&view=compare`);

    const frame = await liveFrame();
    await waitFor(() => {
      expect(screenOf(frame)).toBe('393px 759px');
    });
    expect(screen.getByRole('group', { name: 'Button : Primary, scrollable' })).toBeVisible();
    const strip = document.querySelector<HTMLElement>('.captures');
    expect(strip?.style.getPropertyValue('--max-h')).toBe('852');
  });
});

describe('a story that was captured a little taller than its screen', () => {
  /** An iPhone 16 whose first story is 873 points tall. */
  function slightlyTaller(): void {
    imagesOf(1179, 2619);
    const { stories, ...rest } = initialLibrary();
    apiState.library = {
      ...rest,
      stories: stories.map((story, index) => ({
        ...story,
        width: 1179,
        height: index === 0 ? 2619 : 2556,
      })),
    };
  }

  it('runs in the screen of the device, between the bars of that', async () => {
    slightlyTaller();
    renderApp(`${library}?story=button--primary&view=interactive`);

    expect(screenOf(await liveFrame())).toBe('393px 759px');
    expect(screen.getByLabelText('Viewport')).toHaveDisplayValue('Device (393 × 852)');
  });

  it('is compared with it on that screen, and scrolls there', async () => {
    slightlyTaller();
    renderApp(`${library}?story=button--primary&view=compare`);

    expect(screenOf(await liveFrame())).toBe('393px 759px');
    const capture = await screen.findByRole('group', { name: 'Button : Primary, scrollable' });
    expect(capture.closest<HTMLElement>('.capture')?.style.getPropertyValue('--screen-h')).toBe(
      '852',
    );
  });
});

describe('the live view without a Storybook to show', () => {
  it('tells how to publish one', async () => {
    apiState.storybook = null;
    renderApp(`${library}?story=button--primary&view=interactive`);

    expect(await screen.findByText(/npx targus publish/)).toBeInTheDocument();
    // An app with an on-device Storybook alone has no web one to build yet.
    expect(screen.getByRole('link', { name: 'guide to published Storybooks' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:.*\/docs\/guide\/published-storybook\.md$/),
    );
    expect(viewNames()).toEqual(['Captures', 'Interactive']);
  });

  it('says what is wrong when it cannot be loaded, which is no lack of access', async () => {
    const reason = 'a published Storybook opens only over https';
    server.use(http.get('*/link-1/index.json', () => apiError(403, 'forbidden', reason)));
    renderApp(`${library}?story=button--primary&view=interactive`);

    const problem = await screen.findByRole('alert');
    expect(problem).toHaveTextContent('Could not load the published Storybook');
    expect(problem).toHaveTextContent('A published Storybook opens only over https.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText('No access')).not.toBeInTheDocument();
  });
});

describe('stories that only the Storybook has', () => {
  it('are listed apart, are found by the search, and are stepped to after the others', async () => {
    renderApp(`${library}?story=legacy--old~dark`);
    const webOnly = await screen.findByRole('region', { name: 'Not captured here' });
    expect(within(webOnly).getByRole('button', { name: 'Button' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'j' });

    expect(await screen.findByRole('heading', { name: 'Button : Playground' })).toBeVisible();
    // Never captured, so the live view is all there is of it.
    expect(await liveFrame()).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'View' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'playground' } });
    expect(screen.getByRole('navigation', { name: 'Stories' })).toHaveTextContent('1 of 1');
  });

  it('may be pages of docs, which have no controls', async () => {
    renderApp(`${library}?story=forms-card--docs`);

    const frame = await liveFrame();
    expect(frame.src).toContain('iframe.html?id=forms-card--docs&viewMode=docs');
    expect(screen.queryByRole('button', { name: 'Controls' })).not.toBeInTheDocument();
  });
});

const page = `${library}?story=button--primary&view=interactive`;

describe('the screen of the live story', () => {
  it('is the device of the captures, until another is picked', async () => {
    renderApp(page);

    const frame = await liveFrame();
    expect(screenOf(frame)).toBe('393px 759px');
    expect(document.querySelector('.device.tall')).toBeInTheDocument();
    const picker = screen.getByLabelText('Viewport');
    fireEvent.change(picker, { target: { value: 'tablet' } });
    expect(screenOf(frame)).toBe('768px 1024px');
    fireEvent.change(picker, { target: { value: 'fill' } });
    expect(screenOf(frame)).toBe(' ');
    expect(document.querySelector('.device')).not.toBeInTheDocument();
    // A new size is no new page: the story goes on.
    expect(await liveFrame()).toBe(frame);
  });

  it('has the size of the capture, once that is known', async () => {
    // An iPhone SE.
    imagesOf(750, 1334);
    const { build, ...rest } = initialLibrary();
    apiState.library = { ...rest, build: build && { ...build, pixelRatio: 2 } };
    renderApp(page);

    const frame = await liveFrame();
    await waitFor(() => {
      expect(screenOf(frame)).toBe('375px 667px');
    });
    expect(screen.getByLabelText('Viewport')).toHaveDisplayValue('Device (375 × 667)');
  });
});

describe('the live story without a screen of its own', () => {
  it('is all there is for the story of a web app', async () => {
    const { build, ...rest } = initialLibrary();
    apiState.library = { ...rest, platform: 'web', build: build && { ...build, platform: 'web' } };
    renderApp(page);

    expect(screenOf(await liveFrame())).toBe(' ');
    expect(screen.queryByText(/not the device/)).not.toBeInTheDocument();
  });

  it('is the phone itself on a phone, with the controls put away', async () => {
    vi.stubGlobal('matchMedia', (media: string) => mediaQuery(media, true));
    renderApp(page);

    expect(screenOf(await liveFrame())).toBe(' ');
    expect(screen.queryByRole('region', { name: 'Controls' })).not.toBeInTheDocument();
  });
});
