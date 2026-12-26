import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { comment, commentState, storeThread } from '../../test/comments-api.ts';
import {
  box,
  button,
  holdRefusals,
  loseAnswer,
  open,
  panel,
  texts,
  type,
} from '../../test/comments-page.ts';
import { apiError, apiState, server } from '../../test/msw.ts';

// Answers that fail, are lost, or arrive in the middle of something else.

beforeEach(() => {
  apiState.features = { ...apiState.features, comments: true };
});

describe('a change that fails while something else is typed', () => {
  it('leaves the keyboard where it is', async () => {
    storeThread('snap-changed', [comment('a')]);
    const refusals = holdRefusals();
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
    type('Fixed', 'Reply');
    fireEvent.submit(box('Reply'));
    await screen.findByText('Sending…');
    act(() => {
      box().focus();
    });
    type('Another');

    refusals.release();

    await waitFor(() => {
      expect(box('Reply')).toHaveValue('Fixed');
    });
    expect(box()).toHaveFocus();
    expect(box()).toHaveValue('Another');
  });

  it('does not put the old text of an edit into the new one', async () => {
    storeThread('snap-changed', [comment('a')]);
    const refusals = holdRefusals();
    await open();
    const name = 'Edit your comment';
    fireEvent.click(await screen.findByRole('button', { name }));
    type('Better', name);
    fireEvent.click(button('Save'));
    fireEvent.click(await screen.findByRole('button', { name }));
    expect(box(name)).toHaveValue('Better');

    refusals.release();

    expect(await screen.findByText(/^Not saved:/)).toBeInTheDocument();
    expect(box(name)).toHaveValue('Better');
  });
});

describe('a comment whose answer is lost', () => {
  it('is found where it was stored, and not given back', async () => {
    storeThread('snap-changed', [comment('a', { body: 'Too low' })]);
    await open();
    await screen.findByText('Too low');
    loseAnswer('*/api/snapshots/:id/comments');
    type('Too low');

    fireEvent.click(button('Comment'));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Resolve' })).toHaveLength(2);
    });
    expect(texts()).toEqual(['Too low', 'Too low']);
    expect(box()).toHaveValue('');
    expect(within(panel()).queryByRole('alert')).toBeNull();
  });

  it('is not stored twice when it is sent again after the connection was gone', async () => {
    await open();
    await within(panel()).findByText(/No comments yet/);
    // It is stored, and then nothing gets through for a while.
    loseAnswer('*/api/snapshots/:id/comments');
    server.use(http.get('*/api/snapshots/:id/comments', () => HttpResponse.error()));
    type('Too low');
    fireEvent.click(button('Comment'));
    expect(await within(panel()).findByText(/^Not saved:/)).toBeInTheDocument();
    expect(box()).toHaveValue('Too low');
    server.resetHandlers();

    fireEvent.click(button('Comment'));

    await waitFor(() => {
      expect(texts()).toEqual(['Too low']);
    });
    await waitFor(() => {
      expect(within(panel()).queryByRole('alert')).toBeNull();
    });
    expect(box()).toHaveValue('');
    expect(commentState.threads).toHaveLength(1);
  });
});

describe('a comment that was refused', () => {
  it('is not taken for an earlier one with the same text', async () => {
    storeThread('snap-changed', [comment('a', { body: 'Too low' })]);
    await open();
    await screen.findByText('Too low');
    server.use(
      http.post('*/api/snapshots/:id/comments', () => apiError(500, 'internal', 'no database')),
    );
    type('Too low');

    fireEvent.click(button('Comment'));

    expect(await within(panel()).findByText(/^Not saved:/)).toBeInTheDocument();
    expect(box()).toHaveValue('Too low');
  });
});

describe('a reply whose answer is lost', () => {
  it('is found where it was stored', async () => {
    storeThread('snap-changed', [comment('a')]);
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
    loseAnswer('*/api/comments/:id/replies');
    type('Fixed', 'Reply');
    fireEvent.submit(box('Reply'));
    // Both comments are the reviewer's own, and stored.
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Edit your comment' })).toHaveLength(2);
    });
    expect(texts()).toEqual(['Text of a', 'Fixed']);
    expect(screen.queryByRole('textbox', { name: 'Reply' })).toBeNull();
    expect(within(panel()).queryByRole('alert')).toBeNull();
  });
});
