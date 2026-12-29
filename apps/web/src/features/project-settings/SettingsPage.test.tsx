import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { queryKeys } from '../../api-client/index.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';
import { projectToken, stubSettingsApi } from '../../test/settings-api.ts';

const path = '/projects/project-1/settings';
const field = (name: string) => screen.findByRole('textbox', { name });
const type = (input: HTMLElement, value: string) => {
  fireEvent.change(input, { target: { value } });
};
const save = () => screen.getByRole('button', { name: 'Save changes' });

describe('SettingsPage', () => {
  it('is reached from every page of a project, on the rail', async () => {
    stubSettingsApi();
    for (const from of ['/projects/project-1', '/builds/build-12']) {
      const page = renderApp(from);
      const rail = await screen.findByRole('navigation', { name: 'App' });
      fireEvent.click(await within(rail).findByRole('link', { name: 'Settings' }));

      expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      expect(document.title).toBe('Settings · Mobile app · targus');
      expect(within(rail).getByRole('link', { name: 'Settings' })).toHaveClass('active');
      expect(within(rail).getByRole('link', { name: 'Builds' })).not.toHaveClass('active');
      page.unmount();
    }
  });

  it('says why there is nothing to see', async () => {
    server.use(
      http.get('*/api/projects/project-1', () =>
        apiError(403, 'forbidden', 'you are not a member of acme'),
      ),
    );
    renderApp(path);

    expect(await screen.findByRole('alert')).toHaveTextContent('You are not a member of acme.');
  });
});

describe('coming back to the tab', () => {
  it('does not ask GitHub about their access each time', async () => {
    const api = stubSettingsApi();
    renderApp(path);
    await screen.findByText('GitHub Actions');

    api.readOnlyReason = 'asked again';
    api.tokens = [projectToken({ id: 'new', name: 'CircleCI' })];
    fireEvent(window, new Event('visibilitychange'));

    // The tokens, which cost GitHub nothing, are read again.
    expect(await screen.findByText('CircleCI')).toBeInTheDocument();
    expect(screen.queryByText(/asked again/)).not.toBeInTheDocument();
  });
});

describe('the general settings', () => {
  it('saves only what was changed, and shows the new name everywhere', async () => {
    const api = stubSettingsApi();
    renderApp(path);
    const name = await field('Name');
    expect(save()).toHaveAttribute('aria-disabled', 'true');
    expect(await field('Allowed differing pixels')).toHaveAttribute('placeholder', '20 (default)');

    type(name, 'Shop');
    type(await field('Allowed differing pixels'), '5');
    fireEvent.click(save());

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.calls).toEqual([['PATCH', { name: 'Shop', maxDiffPixels: 5 }]]);
    expect(name).toHaveValue('Shop');
    expect(save()).toHaveAttribute('aria-disabled', 'true');
    // In the bar over the page.
    expect(await screen.findByRole('link', { name: 'Shop' })).toBeInTheDocument();

    type(await field('Default branch'), 'trunk');
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('points at what is wrong before it sends anything', async () => {
    const api = stubSettingsApi();
    renderApp(path);
    const pixels = await field('Allowed differing pixels');
    type(pixels, '0.1%');
    expect(pixels).toBeValid();

    fireEvent.click(save());

    expect(pixels).toBeInvalid();
    expect(pixels).toHaveFocus();
    expect(pixels).toHaveAccessibleDescription(/^Enter a whole number from 0 to 100000/);
    expect(api.calls).toEqual([]);

    type(pixels, '0');
    expect(pixels).toBeValid();
    fireEvent.click(save());
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.calls).toEqual([['PATCH', { maxDiffPixels: 0 }]]);
  });
});

describe('what was typed', () => {
  it('stays when saving fails, with the reason', async () => {
    stubSettingsApi();
    const reason = 'changing this project needs write access to acme/mobile';
    server.use(
      http.patch('*/api/projects/project-1', () => apiError(403, 'forbidden', reason), {
        once: true,
      }),
    );
    renderApp(path);
    const name = await field('Name');
    type(name, 'Shop');
    fireEvent.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      `Could not save the settings: ${reason}`,
    );
    expect(name).toHaveValue('Shop');

    fireEvent.click(save());
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('stays when the page refreshes itself', async () => {
    const api = stubSettingsApi();
    const { queryClient } = renderApp(path);
    const name = await field('Name');
    type(name, 'Shop');

    api.settings = { ...api.settings, defaultBranch: 'trunk' };
    await queryClient.invalidateQueries({ queryKey: queryKeys.projectSettings('project-1') });

    expect(await screen.findByDisplayValue('trunk')).toBeInTheDocument();
    expect(name).toHaveValue('Shop');
  });
});

describe('what was typed and not saved', () => {
  it('is not left behind without asking, until it is saved', async () => {
    stubSettingsApi();
    const { router } = renderApp(path);
    const name = await field('Name');
    type(name, 'Shop');

    fireEvent.click(screen.getByRole('link', { name: 'Builds' }));
    await screen.findByRole('dialog', { name: 'Leave without saving?' });
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(name).toHaveValue('Shop');

    fireEvent.click(save());
    await screen.findByText('Saved');
    fireEvent.click(screen.getByRole('link', { name: 'Builds' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1');
    });
  });
});

describe('without write access', () => {
  const reason = 'changing this project needs write access to acme/mobile';

  it('shows everything, changes nothing and says why', async () => {
    stubSettingsApi({ readOnlyReason: reason });
    renderApp(path);

    expect(await screen.findByText(new RegExp(reason))).toBeInTheDocument();
    expect(await field('Name')).toHaveValue('Mobile app');
    for (const input of screen.getAllByRole('textbox')) expect(input).toHaveAttribute('readonly');
    expect(await screen.findByText('GitHub Actions')).toBeInTheDocument();
    const page = within(screen.getByRole('main'));
    expect(page.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Check again',
      // The two lines for the terminal, which change nothing here.
      'Copy',
    ]);
  });

  it('lets them go on once they have it', async () => {
    const api = stubSettingsApi({ readOnlyReason: reason });
    renderApp(path);
    const again = await screen.findByRole('button', { name: 'Check again' });

    api.readOnlyReason = null;
    fireEvent.click(again);

    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(reason))).not.toBeInTheDocument();
  });
});

const openDialog = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Delete project…' }));
  return within(screen.getByRole('dialog', { name: 'Delete Mobile app?' }));
};

describe('deleting the project', () => {
  it('needs the repository typed, then leaves for the projects without it', async () => {
    const api = stubSettingsApi();
    const { router, queryClient } = renderApp(path);
    const dialog = await openDialog();
    const repo = dialog.getByRole('textbox', { name: 'Type acme/mobile to confirm' });
    expect(repo).toHaveFocus();
    const confirm = dialog.getByRole('button', { name: 'Delete project' });

    type(repo, 'acme/mob');
    expect(confirm).toBeDisabled();
    fireEvent.submit(repo);
    expect(api.calls).toEqual([]);
    type(repo, 'acme/mobile ');
    fireEvent.click(confirm);

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(api.calls).toEqual([['DELETE', { repo: 'acme/mobile' }]]);
    expect(queryClient.getQueryData(queryKeys.projectSettings('project-1'))).toBeUndefined();
  });
});

describe('a project that is not deleted', () => {
  it('stays, with the reason', async () => {
    stubSettingsApi();
    server.use(
      http.delete('*/api/projects/project-1', () =>
        apiError(500, 'internal', 'Internal Server Error', 'req-9'),
      ),
    );
    renderApp(path);
    const dialog = await openDialog();
    type(dialog.getByRole('textbox'), 'acme/mobile');
    fireEvent.click(dialog.getByRole('button', { name: 'Delete project' }));

    const alert = await dialog.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Could not delete the project: something went wrong on the server.',
    );
    expect(alert).toHaveTextContent('report this request id: req-9');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says so when the session is over, once', async () => {
    stubSettingsApi();
    server.use(
      http.delete('*/api/projects/project-1', () => {
        apiState.signedIn = false;
        return apiError(401, 'unauthorized', 'Sign in first');
      }),
    );
    renderApp(path);
    const dialog = await openDialog();
    type(dialog.getByRole('textbox'), 'acme/mobile');
    fireEvent.click(dialog.getByRole('button', { name: 'Delete project' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      /^Not saved: your session has expired. Sign in again, then retry.$/,
    );
  });
});

describe('while the project is being deleted', () => {
  it('the dialog stays', async () => {
    stubSettingsApi();
    let finish = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    server.use(
      http.delete('*/api/projects/project-1', async () => {
        await held;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp(path);
    const dialog = await openDialog();
    type(dialog.getByRole('textbox'), 'acme/mobile');
    fireEvent.click(dialog.getByRole('button', { name: 'Delete project' }));
    await dialog.findByRole('button', { name: 'Deleting…' });

    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    finish();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
