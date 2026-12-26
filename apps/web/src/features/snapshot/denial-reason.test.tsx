import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { comment, commentState, hubot, storeThread } from '../../test/comments-api.ts';
import {
  box,
  button,
  holdDecisions,
  loseAnswer,
  open,
  texts,
  type,
} from '../../test/comments-page.ts';
import { mediaQuery } from '../../test/media.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { loadImages } from '../../test/render.tsx';

beforeEach(() => {
  apiState.features = { ...apiState.features, comments: true };
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the reason of a denial', () => {
  const deny = (): HTMLElement => button('Deny with this reason');

  it('is what was written, and is shown as a comment', async () => {
    await open();
    loadImages();
    expect(deny()).toHaveAttribute('aria-disabled', 'true');
    type('The icon overlaps');

    fireEvent.click(deny());

    expect(await screen.findByText('Reason for denial')).toBeInTheDocument();
    expect(texts()).toEqual(['The icon overlaps']);
    expect(screen.getByRole('status', { name: 'Review' })).toHaveTextContent('Denied');
    expect(box()).toHaveValue('');
    // It is denied: there is nothing left to deny.
    expect(screen.queryByRole('button', { name: 'Deny with this reason' })).toBeNull();
  });

  it('waits for the images, and stays in the box when the denial fails', async () => {
    server.use(
      http.post('*/api/snapshots/:id/review', () => apiError(409, 'conflict', 'try again')),
    );
    await open();
    type('The icon overlaps');
    fireEvent.click(deny());
    expect(apiState.calls).toEqual([]);
    loadImages();

    fireEvent.click(deny());

    expect(await screen.findByRole('alert', { name: 'Failed decisions' })).toBeInTheDocument();
    expect(box()).toHaveValue('The icon overlaps');
  });

  it('closes the drawer of a phone and goes on with the review', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((media) => mediaQuery(media, true));
    await open('/builds/build-12/snapshots/snap-new?filter=unreviewed&comments=open');
    loadImages();
    type('Not this one');

    fireEvent.click(deny());

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Button : Primary');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(commentState.threads).toMatchObject([{ comments: [{ body: 'Not this one' }] }]);
  });
});

/** Stores the denial, and then fails before its reason is stored, as the API can. */
function loseReason(): void {
  server.use(
    http.post(
      '*/api/snapshots/:id/review',
      ({ params }) => {
        apiState.snapshots = apiState.snapshots.map((snapshot) =>
          snapshot.id === params.id ? { ...snapshot, review: 'denied' } : snapshot,
        );
        return apiError(500, 'internal', 'no database');
      },
      { once: true },
    ),
  );
}

describe('a reason that is not stored with its denial', () => {
  it('is said to be missing, and can be added', async () => {
    await open();
    loadImages();
    type('The icon overlaps');
    loseReason();

    fireEvent.click(button('Deny with this reason'));

    const lost = await screen.findByRole('alert', { name: 'Reasons not saved' });
    expect(lost).toHaveTextContent('Button / Primary is denied, but without your reason.');
    expect(screen.queryByRole('alert', { name: 'Failed decisions' })).toBeNull();
    expect(box()).toHaveValue('The icon overlaps');
    fireEvent.click(button('Add as the reason'));

    expect(await screen.findByText('Reason for denial')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('alert', { name: 'Reasons not saved' })).toBeNull();
    });
    expect(texts()).toEqual(['The icon overlaps']);
    expect(box()).toHaveValue('');
  });

  it('is not said to be missing when only the answer was lost', async () => {
    await open();
    loadImages();
    type('The icon overlaps');
    loseAnswer('*/api/snapshots/:id/review');

    fireEvent.click(button('Deny with this reason'));

    expect(await screen.findByText('Reason for denial')).toBeInTheDocument();
    await waitFor(() => {
      expect(box()).toHaveValue('');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(commentState.threads).toHaveLength(1);
  });

  it('is on the page of a phone, whose drawer has closed', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((media) => mediaQuery(media, true));
    await open();
    loadImages();
    type('The icon overlaps');
    loseReason();

    fireEvent.click(button('Deny with this reason'));

    const lost = await screen.findByRole('alert', { name: 'Reasons not saved' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(lost).getByRole('link', { name: 'Button / Primary' }));
    expect(await screen.findByRole('dialog', { name: 'Comments' })).toBeInTheDocument();
    expect(box()).toHaveValue('The icon overlaps');
  });
});

describe('a story that was denied without a reason', () => {
  it('is offered in the message, also when the review has moved on', async () => {
    const { router } = await open('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    loadImages();
    fireEvent.keyDown(window, { key: 'd' });
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Button : Primary');
    });

    fireEvent.click(screen.getByRole('link', { name: 'Add a reason' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Avatar : Large');
    });
    expect(router.state.location.search).toEqual({ filter: 'unreviewed', comments: 'open' });
    loadImages();
    type('Too dark');
    fireEvent.click(await screen.findByRole('button', { name: 'Add as the reason' }));
    expect(await screen.findByText('Added the reason to Avatar / Large')).toBeInTheDocument();
    expect(commentState.threads).toMatchObject([
      { snapshotId: 'snap-new', comments: [{ kind: 'denial', body: 'Too dark' }] },
    ]);
  });

  it('offers nothing after an approval, or while comments are off', async () => {
    await open();
    loadImages();
    fireEvent.keyDown(window, { key: 'a' });
    await screen.findByText('Approved Button / Primary');
    expect(screen.queryByRole('link', { name: 'Add a reason' })).toBeNull();
    cleanup();

    apiState.features = { ...apiState.features, comments: false };
    await open();
    loadImages();
    fireEvent.keyDown(window, { key: 'd' });
    await screen.findByText('Denied Button / Primary');
    expect(screen.queryByRole('link', { name: 'Add a reason' })).toBeNull();
  });
});

describe('the text of a reason', () => {
  it('stays when it was changed while the denial was on its way', async () => {
    const decisions = holdDecisions();
    await open();
    loadImages();
    type('The icon overlaps');
    fireEvent.click(button('Deny with this reason'));
    type('The icon overlaps the text');

    decisions.release();

    expect(await screen.findByText('Reason for denial')).toBeInTheDocument();
    expect(box()).toHaveValue('The icon overlaps the text');
  });

  it('is no longer called the reason of a denial that was undone', async () => {
    storeThread('snap-changed', [comment('a', { kind: 'denial' })]);
    storeThread('snap-old', [comment('b', { kind: 'denial', author: hubot })], {
      build: { id: 'build-11', number: 11 },
      shownOn: ['snap-old', 'snap-changed'],
    });
    await open();

    expect(await screen.findByText('Reason for a denial, since undone')).toBeInTheDocument();
    // What became of the denial in the earlier build is not known here.
    expect(screen.getAllByText('Reason for denial')).toHaveLength(1);
  });
});
