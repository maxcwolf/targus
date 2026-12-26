import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { comment, storeThread } from '../../test/comments-api.ts';
import { box, button, holdAnswers, open, panel, texts, type } from '../../test/comments-page.ts';
import { apiError, apiState, server } from '../../test/msw.ts';

beforeEach(() => {
  apiState.features = { ...apiState.features, comments: true };
});

describe('a comment that is not stored', () => {
  it('gives a text back that could not be stored, wherever the reviewer is by then', async () => {
    server.use(
      http.post('*/api/snapshots/:id/comments', async () => {
        await delay(30);
        return apiError(409, 'conflict', 'try again');
      }),
    );
    await open();
    await within(panel()).findByText(/No comments yet/);
    type('Too low');
    fireEvent.click(button('Comment'));
    expect(await screen.findByText('Sending…')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'j' });

    const lost = await screen.findByRole('alert', { name: 'Comments not saved' });
    expect(lost).toHaveTextContent('Button / Primary: try again Your comment is kept as a draft.');
    expect(box()).toHaveValue('');
    fireEvent.click(within(lost).getByRole('link', { name: 'Button / Primary' }));

    await waitFor(() => {
      expect(box()).toHaveValue('Too low');
    });
    expect(within(panel()).getByRole('alert')).toHaveTextContent('Not saved: try again');
    expect(screen.queryByRole('alert', { name: 'Comments not saved' })).toBeNull();
    server.resetHandlers();
    fireEvent.click(button('Comment'));
    await waitFor(() => {
      expect(texts()).toEqual(['Too low']);
    });
    expect(within(panel()).queryByRole('alert')).toBeNull();
  });
});

describe('a comment that was given up', () => {
  it('is no longer listed once its text has been cleared', async () => {
    server.use(
      http.post('*/api/snapshots/:id/comments', () => apiError(409, 'conflict', 'try again')),
    );
    await open();
    type('Too low');
    fireEvent.click(button('Comment'));
    await waitFor(() => {
      expect(box()).toHaveValue('Too low');
    });

    type('');
    fireEvent.keyDown(window, { key: 'j' });

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Card : Default');
    });
    expect(screen.queryByRole('alert', { name: 'Comments not saved' })).toBeNull();
  });
});

describe('a change that is refused', () => {
  it('takes a change back that was refused, and keeps the new text', async () => {
    storeThread('snap-changed', [comment('a')]);
    server.use(
      http.patch('*/api/comments/:id', () => apiError(403, 'forbidden', 'not yours')),
      http.put('*/api/comments/:id/resolved', () => apiError(403, 'forbidden', 'not yours')),
    );
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    expect(await screen.findByText(/Could not resolve it: not yours/)).toBeInTheDocument();
    expect(texts()).toEqual(['Text of a']);

    fireEvent.click(button('Edit your comment'));
    type('Better', 'Edit your comment');
    fireEvent.click(button('Save'));

    expect(await screen.findByText(/Not saved: not yours/)).toBeInTheDocument();
    expect(box('Edit your comment')).toHaveValue('Better');
    fireEvent.click(button('Cancel'));
    expect(texts()).toEqual(['Text of a']);
  });

  it('is no longer listed once the reviewer dismisses it', async () => {
    storeThread('snap-changed', [comment('a')]);
    server.use(
      http.put('*/api/comments/:id/resolved', () => apiError(403, 'forbidden', 'not yours')),
    );
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    await screen.findByText(/Could not resolve it/);
    fireEvent.click(button('Close the comments'));
    const lost = await screen.findByRole('alert', { name: 'Comments not saved' });
    expect(lost).toHaveTextContent('A thread was not resolved or opened again.');

    fireEvent.click(button('Dismiss Button / Primary'));

    await waitFor(() => {
      expect(lost).not.toBeInTheDocument();
    });
  });
});

describe('a comment that fails while the next is typed', () => {
  it('puts a text that failed before the one typed since', async () => {
    const answers = holdAnswers();
    await open();
    await within(panel()).findByText(/No comments yet/);
    type('First');
    fireEvent.click(button('Comment'));
    await screen.findByText('Sending…');
    type('Second');
    server.use(http.post('*/api/snapshots/:id/comments', () => HttpResponse.error()));

    answers.release();

    await waitFor(() => {
      expect(texts()).toEqual(['First']);
    });
    fireEvent.click(button('Comment'));
    type('Third');
    await waitFor(() => {
      expect(box()).toHaveValue('Second\n\nThird');
    });
  });
});
