import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { comment, hubot, storeThread } from '../../test/comments-api.ts';
import { box, button, open, page, panel, texts } from '../../test/comments-page.ts';
import { mediaQuery } from '../../test/media.ts';
import { apiError, apiState, server } from '../../test/msw.ts';

beforeEach(() => {
  apiState.features = { ...apiState.features, comments: true };
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the button and the key of the comments', () => {
  it('open and close from the bar, and stay open from one snapshot to the next', async () => {
    storeThread('snap-changed', [comment('a'), comment('b', { author: hubot })]);
    const { router } = await open(page);
    const toggle = await screen.findByRole('button', {
      name: 'Comments: 2 comments, 1 unresolved',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(texts()).toEqual(['Text of a', 'Text of b']);
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Nothing takes the keyboard from the review: `j` still moves on.
    fireEvent.keyDown(window, { key: 'j' });
    expect(await within(panel()).findByText(/No comments yet/)).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ filter: 'all', comments: 'open' });

    fireEvent.click(button('Close the comments'));

    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Comments' })).toBeNull();
    });
    expect(router.state.location.search).toEqual({ filter: 'all' });
    expect(button('Comments')).toHaveFocus();
  });

  it('open on m with the box in focus, which it is not on the next snapshot', async () => {
    await open(page);

    fireEvent.keyDown(window, { key: 'm' });

    await waitFor(() => {
      expect(box()).toHaveFocus();
    });
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box()).not.toHaveFocus();
    fireEvent.keyDown(window, { key: 'm' });
    expect(box()).toHaveFocus();
    act(() => {
      box().blur();
    });
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Card : Default');
    });
    expect(box()).not.toHaveFocus();
  });
});

describe('the comments panel', () => {
  it('say when they cannot be read, and are read again on request', async () => {
    server.use(
      http.get('*/api/snapshots/:id/comments', () => apiError(403, 'forbidden', 'not yours'), {
        once: true,
      }),
    );
    storeThread('snap-changed', [comment('a')]);
    await open();
    expect(await within(panel()).findByRole('alert')).toHaveTextContent(
      'Could not load the comments: not yours',
    );

    fireEvent.click(button('Try again'));

    expect(await screen.findByText('Text of a')).toBeInTheDocument();
  });

  it('are a drawer on a phone', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((media) => mediaQuery(media, true));
    const { router } = await open(page);

    fireEvent.click(button('Comments'));

    const drawer = await screen.findByRole('dialog', { name: 'Comments' });
    expect(within(drawer).getByRole('textbox', { name: 'New comment' })).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(router.state.location.search).toEqual({ filter: 'all' });
  });

  it('are nowhere while the feature is off', async () => {
    apiState.features = { ...apiState.features, comments: false };
    const asked = vi.fn();
    server.use(http.get('*/api/*/:id/comments', asked));
    await open();

    fireEvent.keyDown(window, { key: 'm' });

    expect(screen.queryByRole('button', { name: /Comments/ })).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Comments' })).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('threads of earlier builds', () => {
  it('say where they were written, and are resolved for both', async () => {
    storeThread('snap-old', [comment('a', { body: 'See https://a.test/x.' })], {
      build: { id: 'build-11', number: 11 },
      shownOn: ['snap-old', 'snap-changed'],
    });
    await open();

    const link = await screen.findByRole('link', { name: 'build 11' });
    expect(link).toHaveAttribute(
      'href',
      '/builds/build-11/snapshots/snap-old?filter=all&comments=open',
    );
    const address = screen.getByRole('link', { name: 'https://a.test/x' });
    expect(address).toHaveAttribute('rel', expect.stringContaining('noopener noreferrer'));
    fireEvent.click(button('Resolve'));

    expect(await screen.findByText('Resolved')).toBeInTheDocument();
    expect(button('Open again')).toBeInTheDocument();
  });
});
