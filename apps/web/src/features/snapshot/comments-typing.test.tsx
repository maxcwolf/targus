import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { box, button, holdDecisions, open, page, type } from '../../test/comments-page.ts';
import { apiState } from '../../test/msw.ts';
import { loadImages } from '../../test/render.tsx';

// What is typed as text must never decide a story.

const unreviewed = '/builds/build-12/snapshots/snap-new?filter=unreviewed';
const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 });
const press = (key: string): void => {
  fireEvent.keyDown(document.activeElement ?? window, { key, bubbles: true });
};
/** Lets the page do what it would do by itself. */
const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

beforeEach(() => {
  apiState.features = { ...apiState.features, comments: true };
});

describe('a comment written while a decision is being saved', () => {
  it('keeps the page on its story, so that no letter decides the next one', async () => {
    const decisions = holdDecisions();
    await open(unreviewed);
    loadImages();
    press('d');
    press('m');
    await waitFor(() => {
      expect(box()).toHaveFocus();
    });
    type('The lab');

    decisions.release();

    expect(await screen.findByText(/^Denied Avatar \/ Large/)).toBeInTheDocument();
    await settle();
    expect(heading()).toHaveTextContent('Avatar : Large');
    expect(box()).toHaveFocus();
    expect(box()).toHaveValue('The lab');
    for (const letter of 'a d') press(letter);
    await settle();
    expect(apiState.calls).toEqual(['POST /api/snapshots/snap-new/review']);
  });

  it('keeps it there before anything is typed, and when the answer beats the box', async () => {
    const decisions = holdDecisions();
    await open(unreviewed);
    loadImages();
    press('a');
    press('m');

    decisions.release();

    expect(await screen.findByText('Approved Avatar / Large')).toBeInTheDocument();
    await settle();
    expect(heading()).toHaveTextContent('Avatar : Large');
    expect(box()).toHaveFocus();
  });
});

describe('letters typed before the box is there', () => {
  it('decide nothing', async () => {
    await open(unreviewed);
    loadImages();
    press('m');
    press('a');
    press('j');

    await waitFor(() => {
      expect(box()).toHaveFocus();
    });
    await settle();
    expect(heading()).toHaveTextContent('Avatar : Large');
    expect(apiState.calls).toEqual([]);
  });
});

describe('a comment written while an undo is being saved', () => {
  it('is not left when that is answered', async () => {
    await open(unreviewed);
    loadImages();
    press('a');
    await waitFor(() => {
      expect(heading()).toHaveTextContent('Button : Primary');
    });
    const decisions = holdDecisions();
    press('u');
    press('m');
    await waitFor(() => {
      expect(box()).toHaveFocus();
    });

    decisions.release();

    expect(await screen.findByText('Avatar / Large is unreviewed again')).toBeInTheDocument();
    await settle();
    expect(heading()).toHaveTextContent('Button : Primary');
  });
});

describe('a comment that was written and not sent', () => {
  it('keeps the page on its story after a decision, and says why', async () => {
    await open(`${unreviewed}&comments=open`);
    loadImages();
    type('Too low');

    press('a');

    expect(
      await screen.findByText('Approved Avatar / Large. Your comment is not sent yet'),
    ).toBeInTheDocument();
    await settle();
    expect(heading()).toHaveTextContent('Avatar : Large');
  });

  it('is marked on the button of the comments while they are closed', async () => {
    await open();
    expect(button('Comments')).not.toHaveTextContent('Draft');
    type('Too low');
    expect(button('Comments')).not.toHaveTextContent('Draft');

    fireEvent.click(button('Close the comments'));

    expect(await screen.findByRole('button', { name: 'Comments, unsent draft' })).toHaveTextContent(
      'Draft',
    );
  });
});

describe('Escape', () => {
  it('leaves the box, then closes the comments, then goes back to the build', async () => {
    const { router } = await open(page);
    press('m');
    await waitFor(() => {
      expect(box()).toHaveFocus();
    });

    press('Escape');
    expect(box()).not.toHaveFocus();
    press('Escape');

    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Comments' })).toBeNull();
    });
    expect(router.state.location.pathname).toBe('/builds/build-12/snapshots/snap-changed');
    press('Escape');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/builds/build-12');
    });
  });
});
