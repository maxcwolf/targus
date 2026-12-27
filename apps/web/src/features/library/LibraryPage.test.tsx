import { fireEvent, screen, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';

import { emptyLibrary, hash, initialLibrary, libraryStory, project } from '../../test/fixtures.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

const library = `/projects/${project.id}/library`;

const thumbnail = (digit: string): string =>
  `/api/projects/${project.id}/images/${hash(digit)}/thumbnail`;

function cardNames(): string[] {
  return [...document.querySelectorAll('.story-card')].map(
    (card) => card.getAttribute('aria-label') ?? '',
  );
}

const findSidebar = () => screen.findByRole('navigation', { name: 'Library stories' });

/** The Card story in three more variants, as a build with dark mode and other devices has it. */
function captureCardVariants(): void {
  const { stories, ...rest } = initialLibrary();
  const card = { storyId: 'card--default', title: 'Forms/Card', name: 'Default' };
  const variants = ['dark', 'iPad', 'ax5'].map((variant, index) =>
    libraryStory({ ...card, variant, imageHash: hash(String(index + 5)) }),
  );
  apiState.library = { ...rest, stories: [...stories, ...variants] };
}

describe('LibraryPage overview', () => {
  it('shows every story of the accepted main build, grouped by component', async () => {
    renderApp(library);

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument();
    const header = document.querySelector('.library-header');
    expect(header).toHaveTextContent('4 stories·Accepted pictures·as ofBuild 10onmain·1234567');
    expect(screen.getByRole('link', { name: 'Build 10' })).toHaveAttribute(
      'href',
      '/builds/build-10?filter=all',
    );
    expect(cardNames()).toEqual([
      'Button : Primary',
      'Button : Secondary',
      'Forms/Card : Default',
      'legacy : legacy--old',
    ]);
    const buttons = screen.getByRole('region', { name: 'Button' });
    expect(within(buttons).getByRole('heading')).toHaveTextContent('Button · 2');
    const card = within(buttons).getByRole('link', { name: 'Button : Primary' });
    expect(card).toHaveAttribute('href', `${library}?story=button--primary`);
    expect(card.querySelector('img')).toHaveAttribute('src', thumbnail('1'));
  });

  it('has one card per story, which says how many more variants it has', async () => {
    captureCardVariants();
    renderApp(library);

    const card = await screen.findByRole('link', { name: 'Forms/Card : Default, +3 variants' });
    expect(card).toHaveTextContent('+3 variants');
    expect(card.querySelector('img')).toHaveAttribute('src', thumbnail('3'));
    expect(cardNames()).toHaveLength(4);
    expect(document.querySelector('.library-header')).toHaveTextContent('4 stories');
  });

  it('filters the grid and the sidebar with the search box', async () => {
    renderApp(library);
    const search = await screen.findByRole('searchbox', { name: 'Find stories' });

    fireEvent.change(search, { target: { value: 'BUTTON sec' } });
    expect(cardNames()).toEqual(['Button : Secondary']);
    const sidebar = await findSidebar();
    expect(within(sidebar).getByRole('link', { name: 'Secondary' })).toBeInTheDocument();
    expect(within(sidebar).queryByRole('link', { name: 'Primary' })).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'nothing like this' } });
    expect(screen.getByText('No stories match your search')).toBeInTheDocument();
    expect(within(sidebar).getByText('No match')).toBeInTheDocument();
  });

  it('finds a story by the name of one of its variants', async () => {
    captureCardVariants();
    renderApp(library);

    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'ipad' } });

    expect(cardNames()).toEqual(['Forms/Card : Default, +3 variants']);
  });
});

describe('LibraryPage search', () => {
  it('starts the list at its top for what is typed, wherever it was scrolled to', async () => {
    renderApp(library);
    const search = await screen.findByRole('searchbox', { name: 'Find stories' });
    const sidebar = await findSidebar();
    sidebar.scrollTop = 300;

    fireEvent.change(search, { target: { value: 'card' } });

    expect(sidebar.scrollTop).toBe(0);
  });
});

describe('LibraryPage sidebar', () => {
  it('is a tree with folders open, components closed and one row per story', async () => {
    captureCardVariants();
    renderApp(library);
    const sidebar = await findSidebar();

    expect(within(sidebar).getByRole('button', { name: 'Forms' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const card = within(sidebar).getByRole('button', { name: 'Card' });
    expect(card).toHaveAttribute('aria-expanded', 'false');
    expect(within(sidebar).getAllByRole('link')).toHaveLength(1);

    fireEvent.click(card);
    expect(within(sidebar).getByRole('link', { name: /^Default/ })).toHaveTextContent(
      'Default4 variants',
    );
    fireEvent.click(card);
    expect(within(sidebar).getAllByRole('link')).toHaveLength(1);
  });

  it('opens the way to the story on screen, and leaves it open after stepping on', async () => {
    renderApp(`${library}?story=button--secondary`);
    const sidebar = await findSidebar();
    expect(within(sidebar).getByRole('link', { name: 'Secondary' })).toBeInTheDocument();
    expect(within(sidebar).queryByRole('link', { name: 'Default' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'j' });

    expect(await within(sidebar).findByRole('link', { name: 'Default' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Secondary' })).toBeInTheDocument();
  });

  it('opens a component closed by hand again when stepping to another of its stories', async () => {
    renderApp(`${library}?story=button--primary`);
    const sidebar = await findSidebar();
    fireEvent.click(within(sidebar).getByRole('button', { name: 'Button' }));
    expect(within(sidebar).queryByRole('link', { name: 'Primary' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'j' });

    expect(await within(sidebar).findByRole('link', { name: 'Secondary' })).toHaveClass('current');
  });

  it('marks only the page on screen as the current one', async () => {
    renderApp(library);
    const sidebar = await findSidebar();
    const current = (): (string | null)[] =>
      [...sidebar.querySelectorAll('[aria-current]')].map((link) => link.textContent);
    expect(current()).toEqual(['All stories']);

    fireEvent.click(screen.getByRole('link', { name: 'Button : Primary' }));

    await screen.findByRole('heading', { name: 'Button : Primary' });
    expect(current()).toEqual(['Primary']);
  });
});

describe('LibraryPage sidebar in the app', () => {
  it('is a drawer on a small screen, which keeps what was opened in it', async () => {
    renderApp(library);
    fireEvent.click(await screen.findByRole('button', { name: 'Stories' }));
    let drawer = screen.getByRole('dialog', { name: 'Stories' });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Button' }));
    fireEvent.click(within(drawer).getByRole('link', { name: 'Secondary' }));

    expect(await screen.findByRole('heading', { name: 'Button : Secondary' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
    drawer = screen.getByRole('dialog', { name: 'Stories' });
    expect(within(drawer).getByRole('link', { name: 'Primary' })).toBeInTheDocument();
  });

  it('marks Library in the rail', async () => {
    renderApp(library);
    await findSidebar();

    const rail = screen.getByRole('navigation', { name: 'App' });
    expect(await within(rail).findByRole('link', { name: 'Library' })).toHaveClass('active');
    expect(within(rail).getByRole('link', { name: 'Builds' })).not.toHaveClass('active');
  });
});

describe('LibraryPage states', () => {
  it('explains an empty library before the first build of main', async () => {
    apiState.library = emptyLibrary;
    renderApp(library);

    expect(await screen.findByText(/its stories show up here/)).toHaveTextContent('main');
    expect(screen.getByRole('link', { name: 'Go to builds' })).toHaveAttribute(
      'href',
      `/projects/${project.id}`,
    );
  });

  it('says so above every story when the one in the address is not in the library', async () => {
    renderApp(`${library}?story=nope`);

    expect(await screen.findByText('This story is not in the library.')).toBeInTheDocument();
    expect(cardNames()).toHaveLength(4);
  });

  it('shows the API error and a not-found message for an unknown project', async () => {
    server.use(
      http.get('*/api/projects/:id/library', () =>
        apiError(403, 'forbidden', 'you are not a member of acme'),
      ),
    );
    renderApp(library);
    expect(await screen.findByText(/not a member of acme/)).toBeInTheDocument();
  });

  it('answers not found for a project the reviewer cannot see', async () => {
    renderApp('/projects/other/library');

    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});
