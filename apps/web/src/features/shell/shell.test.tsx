import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setSingleKeys } from '../../components/single-keys.ts';
import { apiState } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const root = document.documentElement;

/** Runs public/theme.js, as index.html does before the first paint. */
async function loadPage(): Promise<void> {
  delete root.dataset.theme;
  vi.resetModules();
  await import('../../../public/theme.js');
}

async function openMenu(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'Account: octocat' }));
  return screen.getByRole('menu', { name: 'Account: octocat' });
}

async function choose(theme: string): Promise<void> {
  fireEvent.click(within(await openMenu()).getByRole('menuitemradio', { name: theme }));
}

beforeEach(() => {
  localStorage.clear();
  delete root.dataset.theme;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the theme choice', () => {
  it('follows the system until one is chosen', async () => {
    await loadPage();
    renderApp('/');

    expect(within(await openMenu()).getByRole('menuitemradio', { name: 'System' })).toBeChecked();
    expect(root).not.toHaveAttribute('data-theme');
  });

  it('applies at once and is there before the first paint of the next visit', async () => {
    renderApp('/');

    await choose('Dark');
    expect(root).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('menuitemradio', { name: 'Dark' })).toBeChecked();

    await loadPage();
    expect(root).toHaveAttribute('data-theme', 'dark');
  });

  it('forgets the choice when it goes back to the system', async () => {
    localStorage.setItem('targus-theme', 'light');
    await loadPage();
    renderApp('/');
    expect(root).toHaveAttribute('data-theme', 'light');

    await choose('System');

    expect(root).not.toHaveAttribute('data-theme');
    expect(localStorage.getItem('targus-theme')).toBeNull();
  });

  it('ignores a value it does not know', async () => {
    localStorage.setItem('targus-theme', 'sepia');
    await loadPage();

    expect(root).not.toHaveAttribute('data-theme');
  });

  it('works for the visit when the browser blocks storage', async () => {
    const blocked = (): never => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    await loadPage();
    renderApp('/');

    await choose('Dark');

    expect(root).toHaveAttribute('data-theme', 'dark');
  });
});

describe('the keyboard shortcuts', () => {
  it('are listed from the menu, and on ?', async () => {
    renderApp('/');
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Keyboard shortcuts/ }));
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Approve')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it('do not reach the page while the list covers it', async () => {
    const { router } = renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
    await screen.findByRole('heading', { level: 1 });
    fireEvent.keyDown(document.body, { key: '?' });

    fireEvent.keyDown(document.body, { key: 'j' });

    expect(router.state.location.pathname).toBe('/builds/build-12/snapshots/snap-changed');
  });
});

describe('the shortcut of the comments', () => {
  it.each([true, false])('is listed only while they are on (%s)', async (comments) => {
    apiState.features = { ...apiState.features, comments };
    renderApp('/');
    const menu = await openMenu();

    fireEvent.click(within(menu).getByRole('menuitem', { name: /Keyboard shortcuts/ }));

    const listed = screen.queryByText('Write a comment') !== null;
    expect(listed).toBe(comments);
  });
});

describe('single-key shortcuts', () => {
  const page = '/builds/build-12/snapshots/snap-changed?filter=all';
  const singleKeys = async (): Promise<HTMLElement> => {
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Keyboard shortcuts/ }));
    return screen.getByRole('checkbox', { name: /^Single-key shortcuts/ });
  };
  afterEach(() => {
    setSingleKeys(true);
  });

  it('can be turned off, so that a letter decides nothing, and arrows and Esc still work', async () => {
    const { router } = renderApp(page);
    await screen.findByRole('group', { name: 'Viewer mode' });
    loadImages();
    fireEvent.click(await singleKeys());
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(localStorage.getItem('targus-single-keys')).toBe('off');

    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: '?' });
    expect(apiState.calls).toEqual([]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(await screen.findByRole('heading', { name: 'Avatar : Large' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/builds/build-12');
    });

    expect(await singleKeys()).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(localStorage.getItem('targus-single-keys')).toBeNull();
  });

  it('are off from the start in a browser where they were turned off', async () => {
    localStorage.setItem('targus-single-keys', 'off');
    vi.resetModules();
    const fresh = await import('../../components/single-keys.ts');
    expect(fresh.singleKeysOn()).toBe(false);
  });

  it('keep the choice for the visit when the browser blocks storage', async () => {
    const blocked = (): never => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.resetModules();
    const fresh = await import('../../components/single-keys.ts');
    expect(fresh.singleKeysOn()).toBe(true);
    fresh.setSingleKeys(false);
    expect(fresh.singleKeysOn()).toBe(false);
  });
});

describe('the title of the browser tab', () => {
  it.each([
    ['/', 'Projects · targus'],
    ['/projects/project-1', 'Mobile app · targus'],
    ['/builds/build-12', 'Build 12 · Mobile app · targus'],
    [
      '/builds/build-12/snapshots/snap-changed',
      'Button : Primary · Build 12 · Mobile app · targus',
    ],
    ['/projects/project-1/library', 'Library · Mobile app · targus'],
    ['/new', 'New project · targus'],
    ['/nowhere', 'Not found · targus'],
  ])('names %s', async (path, title) => {
    apiState.features = { ...apiState.features, selfServeProjects: true };
    document.title = 'targus';
    renderApp(path);

    await waitFor(() => {
      expect(document.title).toBe(title);
    });
  });
});

describe('what is marked as the current page', () => {
  const marked = (): (string | null)[] =>
    // The page's own lists mark the story and the build they are at.
    [...document.querySelectorAll('.rail, .top-bar, .bar-title')]
      .flatMap((bar) => [...bar.querySelectorAll('[aria-current]')])
      .map((element) => `${element.textContent}: ${element.getAttribute('aria-current') ?? ''}`);

  it('is the section of the page, not each link whose address the page starts with', async () => {
    renderApp('/builds/build-12/snapshots/snap-changed');
    await screen.findByRole('link', { name: /^Back to build/ });
    await screen.findByRole('link', { name: 'Library' });

    expect(marked()).toEqual(['Builds: true']);
  });

  it('is the library, not the project it belongs to', async () => {
    renderApp('/projects/project-1/library');
    await screen.findByRole('link', { name: 'Library' });

    expect(marked()).toEqual(['Library: page']);
  });
});
