import { fireEvent, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiState, apiError, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a page that could not load', () => {
  it('can be tried again without a reload, and has a way out', async () => {
    server.use(
      http.get('*/api/builds/:id', () => apiError(500, 'internal', 'boom'), { once: true }),
    );
    renderApp('/builds/build-12');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('link', { name: 'Back to projects' })).toHaveAttribute(
      'href',
      '/',
    );
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: /Build 12/ })).toBeInTheDocument();
  });

  it('asks for a reload when the server is newer than the page, and shows no raw error', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { href: globalThis.location.href, reload });
    server.use(
      http.get('*/api/builds/:id/snapshots', () =>
        HttpResponse.json({ snapshots: [{ ...apiState.snapshots[0], state: 'sideways' }] }),
      ),
    );
    renderApp('/builds/build-12');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This page is out of date with the server.');
    expect(alert).not.toHaveTextContent('invalid');
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload page' }));
    expect(reload).toHaveBeenCalledOnce();
  });
});
