import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { comment, commentState, hubot, storeThread } from '../../test/comments-api.ts';
import { box, button, holdAnswers, open, panel, texts, type } from '../../test/comments-page.ts';
import { apiState, server } from '../../test/msw.ts';

beforeEach(() => {
  apiState.features = { ...apiState.features, comments: true };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('writing', () => {
  it('shows a comment at once, and stores it', async () => {
    const answers = holdAnswers();
    await open();
    await within(panel()).findByText(/No comments yet/);
    expect(button('Comment')).toHaveAttribute('aria-disabled', 'true');
    type('  Too low\n');

    fireEvent.keyDown(box(), { key: 'Enter', metaKey: true });

    expect(await screen.findByText('Sending…')).toBeInTheDocument();
    expect(texts()).toEqual(['Too low']);
    expect(box()).toHaveValue('');
    // There is nothing to answer or resolve yet.
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
    answers.release();
    expect(await screen.findByRole('button', { name: 'Resolve' })).toBeInTheDocument();
    expect(texts()).toEqual(['Too low']);
    expect(commentState.calls).toEqual([
      ['POST /api/snapshots/snap-changed/comments', { body: 'Too low' }],
    ]);
    expect(await screen.findByRole('button', { name: /1 comment, 1 unresolved/ })).toBeVisible();
  });
});

describe('the box of a reply', () => {
  it('is in sight with its buttons, wherever the thread is', async () => {
    storeThread('snap-changed', [comment('a', { author: hubot })]);
    await open();
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');

    fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));

    expect(scroll.mock.contexts).toEqual([box('Reply').closest('form')]);
  });
});

describe('a thread', () => {
  it('answers a thread, changes a comment of one’s own, resolves and opens again', async () => {
    storeThread('snap-changed', [comment('a', { author: hubot })]);
    await open();
    await screen.findByText('Text of a');
    // Somebody else's comment is not the reviewer's to change.
    expect(screen.queryByRole('button', { name: 'Edit your comment' })).toBeNull();

    fireEvent.click(button('Reply'));
    expect(box('Reply')).toHaveFocus();
    type('Fixed', 'Reply');
    fireEvent.submit(box('Reply'));

    const edit = await screen.findByRole('button', { name: 'Edit your comment' });
    expect(button('Reply')).toHaveFocus();
    fireEvent.click(edit);
    expect(box('Edit your comment')).toHaveValue('Fixed');
    type('Fixed it', 'Edit your comment');
    fireEvent.click(button('Save'));
    expect(await screen.findByText('· edited')).toBeInTheDocument();
    expect(texts()).toEqual(['Text of a', 'Fixed it']);

    fireEvent.click(button('Resolve'));
    expect(await screen.findByText('Resolved')).toBeInTheDocument();
    expect(texts()).toEqual([]);
    fireEvent.click(button('Show 2 comments'));
    expect(texts()).toEqual(['Text of a', 'Fixed it']);
    fireEvent.click(button('Open again'));
    expect(await screen.findByRole('button', { name: 'Reply' })).toBeInTheDocument();

    await waitFor(() => {
      expect(commentState.calls).toEqual([
        ['POST /api/comments/a/replies', { body: 'Fixed' }],
        ['PATCH /api/comments/new-1', { body: 'Fixed it' }],
        ['PUT /api/comments/a/resolved', { resolved: true }],
        ['PUT /api/comments/a/resolved', { resolved: false }],
      ]);
    });
  });

  it('sends nothing for a text that is the same, cancelled or too long', async () => {
    storeThread('snap-changed', [comment('a')]);
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit your comment' }));
    fireEvent.click(button('Save'));
    expect(texts()).toEqual(['Text of a']);
    fireEvent.click(button('Reply'));
    type('Never mind', 'Reply');
    fireEvent.click(button('Cancel'));
    expect(button('Reply')).toHaveFocus();

    type('x'.repeat(4001));
    expect(box()).toHaveAccessibleDescription(/Too long by 1 character\./);
    fireEvent.submit(box());

    expect(commentState.calls).toEqual([]);
  });
});

describe('comments that are on their way', () => {
  it('are shown on their own story only', async () => {
    holdAnswers();
    await open();
    await within(panel()).findByText(/No comments yet/);
    type('Too low');
    fireEvent.click(button('Comment'));
    await screen.findByText('Sending…');

    fireEvent.keyDown(window, { key: 'j' });

    expect(await within(panel()).findByText(/No comments yet/)).toBeInTheDocument();
    expect(texts()).toEqual([]);
    fireEvent.keyDown(window, { key: 'k' });
    expect(await screen.findByText('Sending…')).toBeInTheDocument();
  });

  it('are sent one after the other, and read again after the last', async () => {
    storeThread('snap-changed', [comment('a')]);
    const reads: string[] = [];
    let sent = 0;
    server.events.on('request:start', ({ request }) => {
      const { pathname } = new URL(request.url);
      if (request.method === 'POST') sent += 1;
      if (request.method === 'GET' && pathname.endsWith('snap-changed/comments')) {
        reads.push(`after ${String(commentState.calls.length)}`);
      }
    });
    await open();
    await screen.findByText('Text of a');
    const answers = holdAnswers();
    for (const text of ['One', 'Two']) {
      fireEvent.click(button('Reply'));
      type(text, 'Reply');
      fireEvent.submit(box('Reply'));
    }
    expect(await screen.findAllByText('Sending…')).toHaveLength(2);
    expect(texts()).toEqual(['Text of a', 'One', 'Two']);
    expect(sent).toBe(1);

    answers.release();

    await waitFor(() => {
      expect(reads).toEqual(['after 0', 'after 2']);
    });
    server.events.removeAllListeners();
    expect(commentState.calls.map(([, body]) => body)).toEqual([{ body: 'One' }, { body: 'Two' }]);
    expect(texts()).toEqual(['Text of a', 'One', 'Two']);
  });
});

describe('a comment that was stored', () => {
  it('stays on screen until the comments have been read again', async () => {
    storeThread('snap-changed', [comment('a')]);
    await open();
    await screen.findByText('Text of a');
    const never = new Promise<undefined>(() => undefined);
    server.use(http.get('*/api/snapshots/:id/comments', () => never));
    type('Too low');

    fireEvent.click(button('Comment'));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Resolve' })).toHaveLength(2);
    });
    expect(texts()).toEqual(['Text of a', 'Too low']);
  });
});

describe('the threads of the next story', () => {
  it('are known to be none from the counts, before they are read', async () => {
    storeThread('snap-changed', [comment('a')]);
    const never = new Promise<undefined>(() => undefined);
    server.use(http.get('*/api/snapshots/snap-approved/comments', () => never));
    await open();
    await screen.findByText('Text of a');

    fireEvent.keyDown(window, { key: 'j' });

    expect(await within(panel()).findByText(/No comments yet/)).toBeInTheDocument();
  });
});
