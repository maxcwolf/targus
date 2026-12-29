import { fireEvent, screen, waitFor } from '@testing-library/react';
import { delay, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { server } from '../test/msw.ts';
import { renderApp } from '../test/render.tsx';

describe('the way past the bars and the list of stories', () => {
  it('is the first thing on the page, and gives its heading focus', async () => {
    renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
    const heading = await screen.findByRole('heading', { level: 1 });
    const skip = screen.getByRole('button', { name: 'Skip to content' });
    expect(document.querySelector('a, button, input')).toBe(skip);

    skip.focus();
    fireEvent.click(skip);

    expect(heading).toHaveFocus();
  });

  it('leads to the page itself where that has no heading', async () => {
    server.use(http.get('*/api/me', () => delay('infinite')));
    renderApp('/');

    fireEvent.click(await screen.findByRole('button', { name: 'Skip to content' }));

    expect(screen.getByRole('main')).toHaveFocus();
  });
});

describe('the first page of a visit', () => {
  it('says that it loads until it is known who is there', async () => {
    server.use(http.get('*/api/me', () => delay('infinite')));
    renderApp('/');

    expect(await screen.findByText('Loading…')).toBeInTheDocument();
  });
});

describe('focus when the page changes', () => {
  it('goes to the heading of the new page, once it has loaded', async () => {
    renderApp('/');
    const link = await screen.findByRole('link', { name: 'Mobile app' });
    expect(document.body).toHaveFocus();

    fireEvent.click(link);
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Mobile app' })).toHaveFocus();
    });

    fireEvent.click(await screen.findByRole('link', { name: 'Build 12' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: /Build 12/ })).toHaveFocus();
    });
  });

  it('goes to a story of the library, and back to its card in the overview', async () => {
    const { router } = renderApp('/projects/project-1/library');
    const card = await screen.findByRole('link', { name: 'Button : Secondary' });
    card.focus();
    fireEvent.click(card);
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Button : Secondary' })).toHaveFocus();
    });

    fireEvent.keyDown(window, { key: 'j' });
    await screen.findByRole('heading', { level: 1, name: 'Forms/Card : Default' });
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Forms/Card : Default' })).toHaveFocus();
    });
    expect(router.state.location.hash).toBe('card--default');

    fireEvent.click(screen.getByRole('link', { name: 'Button : Primary' }));
    await screen.findByRole('heading', { level: 1, name: 'Button : Primary' });
    fireEvent.click(screen.getByRole('link', { name: 'All stories' }));
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Button : Primary' })).toHaveFocus();
    });
  });
});
