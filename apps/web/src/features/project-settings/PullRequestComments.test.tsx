import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { apiError, server } from '../../test/msw.ts';
import { webhook } from '../../test/notifications-api.ts';
import { renderApp } from '../../test/render.tsx';
import { type SettingsState, stubSettingsApi } from '../../test/settings-api.ts';

const path = '*/api/projects/project-1';

async function openNotifications(state: Partial<SettingsState> = {}) {
  const api = stubSettingsApi(state);
  renderApp('/projects/project-1/settings');
  const pullRequests = within(await screen.findByRole('region', { name: 'Pull requests' }));
  return { api, pullRequests };
}

describe('comments on pull requests', () => {
  it('are switched on, and wait for a permission nobody accepted yet', async () => {
    const settingsUrl = 'https://github.test/settings/installations/1';
    const { api, pullRequests } = await openNotifications({
      commentAccess: { status: 'not_accepted', settingsUrl },
    });
    const box = pullRequests.getByRole('switch', { name: 'Comment on pull requests' });
    await waitFor(() => {
      expect(box).toHaveAccessibleDescription(/An owner of acme has to accept its new permission/);
    });
    const link = pullRequests.getByRole('link', { name: 'Open on GitHub' });
    expect(link).toHaveAttribute('href', settingsUrl);

    fireEvent.click(box);

    await waitFor(() => {
      expect(api.calls).toEqual([['PATCH', { prComments: true }]]);
    });
    expect(box).toBeChecked();
  });

  it('cannot be switched on when the server has no GitHub App, and says so', async () => {
    const { pullRequests } = await openNotifications({
      commentAccess: { status: 'not_configured', settingsUrl: null },
    });

    expect(await pullRequests.findByText(/has no GitHub App/)).toBeInTheDocument();
    expect(pullRequests.getByRole('switch')).toBeDisabled();
  });

  it('stay as they were when the switch cannot be saved', async () => {
    const { pullRequests } = await openNotifications();
    server.use(http.patch(path, () => apiError(403, 'forbidden', 'no write access')));
    fireEvent.click(pullRequests.getByRole('switch'));

    expect(await pullRequests.findByRole('alert')).toHaveTextContent(
      'Could not save the setting: no write access',
    );
    expect(pullRequests.getByRole('switch')).not.toBeChecked();
  });
});

describe('comments on pull requests, while GitHub is slow', () => {
  it('do not hold up the webhooks while GitHub takes its time, or does not answer', async () => {
    stubSettingsApi({ webhooks: [webhook({ id: 'S' })] });
    server.use(
      http.get(`${path}/notifications/comment-access`, async () => {
        await delay(300);
        return apiError(500, 'internal', 'Internal Server Error');
      }),
    );
    renderApp('/projects/project-1/settings');

    expect(await screen.findByRole('button', { name: 'Actions for S' })).toBeInTheDocument();
    const box = screen.getByRole('switch', { name: 'Comment on pull requests' });
    expect(box).toBeEnabled();
    expect(box).toHaveAccessibleDescription('Asking GitHub whether targus may comment…');
    await waitFor(() => {
      expect(box).toHaveAccessibleDescription(/GitHub did not answer/);
    });
  });
});
