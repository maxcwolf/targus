import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderApp } from '../test/render.tsx';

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
});
