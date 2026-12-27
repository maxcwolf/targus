import { fireEvent, screen, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';

import { readDraft, writeDraft } from '../../components/drafts.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

describe('auth gate', () => {
  it('shows the sign-in link with returnTo set to the current path and search', async () => {
    apiState.signedIn = false;
    renderApp('/builds/build-12?filter=new');

    const link = await screen.findByRole('link', { name: 'Sign in with GitHub' });
    expect(link).toHaveAttribute(
      'href',
      `/api/auth/github?returnTo=${encodeURIComponent('/builds/build-12?filter=new')}`,
    );
    expect(within(screen.getByRole('banner')).queryByText('octocat')).not.toBeInTheDocument();
  });

  it.each([
    ['cancelled', /cancelled on GitHub/],
    ['expired', /took too long/],
    ['failed', /did not complete/],
  ])('says why a sign-in that ended as %s is back here, and offers another', async (why, text) => {
    apiState.signedIn = false;
    renderApp(`/builds/build-12?filter=new&signin=${why}#top`);

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
      'href',
      `/api/auth/github?returnTo=${encodeURIComponent('/builds/build-12?filter=new#top')}`,
    );
  });

  it('says nothing about a reason it does not know', async () => {
    apiState.signedIn = false;
    renderApp('/?signin=toString');

    await screen.findByRole('link', { name: 'Sign in with GitHub' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('signs out, then shows the sign-in panel', async () => {
    renderApp('/');
    const banner = await screen.findByRole('banner');
    expect(await within(banner).findByText('octocat')).toBeInTheDocument();
    expect(banner.querySelector('img.avatar')).toHaveAttribute(
      'src',
      'https://avatars.githubusercontent.com/u/1',
    );

    fireEvent.click(within(banner).getByRole('button', { name: 'Account: octocat' }));
    fireEvent.click(within(banner).getByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByRole('link', { name: 'Sign in with GitHub' })).toBeInTheDocument();
    expect(apiState.calls).toContain('POST /api/auth/logout');
    expect(within(banner).queryByText('octocat')).not.toBeInTheDocument();
  });
});

describe('what was typed and not sent', () => {
  it('is dropped with the session it was typed in', async () => {
    writeDraft('open:snap-new', 'Too low');
    renderApp('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Account: octocat' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    await screen.findByRole('link', { name: 'Sign in with GitHub' });

    expect(readDraft('open:snap-new')).toBeNull();
  });
});

describe('a sign-out that fails', () => {
  it('says that one is still signed in, until it works', async () => {
    server.use(
      http.post('*/api/auth/logout', () => apiError(500, 'internal', 'boom'), { once: true }),
    );
    renderApp('/');
    const signOut = async (): Promise<void> => {
      fireEvent.click(await screen.findByRole('button', { name: 'Account: octocat' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    };

    await signOut();
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Could not sign out/);
    expect(screen.getByText('octocat')).toBeInTheDocument();

    await signOut();
    expect(await screen.findByRole('link', { name: 'Sign in with GitHub' })).toBeInTheDocument();
  });
});

describe('error pages', () => {
  it('shows the API message and a link home on 403', async () => {
    server.use(
      http.get('*/api/builds/:buildId', () =>
        apiError(403, 'forbidden', "You're not a member of acme"),
      ),
    );
    renderApp('/builds/build-12');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("You're not a member of acme");
    expect(within(alert).getByRole('link', { name: 'Back to projects' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('shows only what the API said when it said why, as a sentence', async () => {
    const message = 'nobody can open the projects of acme until the App is installed there';
    server.use(http.get('*/api/projects', () => apiError(403, 'forbidden', message)));
    renderApp('/');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`N${message.slice(1)}.`);
    expect(alert).not.toHaveTextContent(/not a member/);
  });

  it('says "not a member" on a 403 that gives no reason', async () => {
    server.use(http.get('*/api/projects', () => apiError(403, 'forbidden', 'Forbidden')));
    renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent(/not a member/);
  });

  it('shows a sign-in panel when a page query answers 401', async () => {
    server.use(http.get('*/api/projects', () => apiError(401, 'unauthorized', 'Session expired')));
    renderApp('/');

    expect(await screen.findByRole('link', { name: 'Sign in with GitHub' })).toBeInTheDocument();
  });

  it('shows a generic error for a server failure without an error body', async () => {
    server.use(http.get('*/api/projects', () => new Response('boom', { status: 500 })));
    renderApp('/');

    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'targus API answered 500 for /api/projects',
    );
  });
});
