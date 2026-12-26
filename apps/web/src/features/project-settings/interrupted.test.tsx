import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { queryKeys } from '../../api-client/index.ts';
import { project } from '../../test/fixtures.ts';
import { apiError, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';
import { projectToken, type SettingsState, stubSettingsApi } from '../../test/settings-api.ts';

// What happens to a change when something else comes between: a connection that drops, an answer
// that is lost or late, a second click, access that ends.

const one = '*/api/projects/project-1';
const unreachable = 'Could not reach targus. Check your connection, then try again.';

async function openSettings(state: Partial<SettingsState> = {}) {
  const api = stubSettingsApi(state);
  const app = renderApp('/projects/project-1/settings');
  await screen.findByRole('button', { name: 'Revoke GitHub Actions, ends in a1B2' });
  /** Reads the settings again, as the page does after a while. */
  const refresh = () =>
    act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.project('project-1') }));
  return { ...app, api, refresh };
}

const box = (name: string | RegExp) => screen.getByRole('textbox', { name });
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (name: string | RegExp, value: string) => {
  fireEvent.change(box(name), { target: { value } });
};
function deleteProject(): void {
  press('Delete project…');
  type(/to confirm$/, 'acme/mobile');
  press('Delete project');
}

/** Something to wait for, and what ends the wait. */
function gate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe('without a connection', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it.each([
    ['delete the project', deleteProject],
    [
      'revoke the token',
      () => {
        press('Revoke GitHub Actions, ends in a1B2');
        press('Revoke token');
      },
    ],
  ])('says it could not %s, and does not do it later', async (what, tryIt) => {
    await openSettings();
    let sent = 0;
    const drop = () => {
      sent += 1;
      return HttpResponse.error();
    };
    server.use(http.delete(one, drop), http.delete(`${one}/tokens/:id`, drop));
    onlineManager.setOnline(false);
    tryIt();

    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByRole('alert')).toHaveTextContent(`Could not ${what}: ${unreachable}`);
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      onlineManager.setOnline(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toBe(1);
  });
});

describe('an answer that is lost', () => {
  it('does not leave the reviewer on the page of a project that is deleted', async () => {
    const { api } = await openSettings();
    server.use(
      http.delete(
        one,
        () => {
          api.deleted = true;
          return HttpResponse.error();
        },
        { once: true },
      ),
      http.delete(one, () => apiError(404, 'not_found', 'no project project-1')),
    );
    deleteProject();
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      unreachable,
    );

    press('Delete project');

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
  });

  it('still shows the token that was made, to revoke it', async () => {
    const { api } = await openSettings();
    server.use(
      http.post(`${one}/tokens`, () => {
        api.tokens = [projectToken({ id: 'lost', name: 'CircleCI' }), ...api.tokens];
        return HttpResponse.error();
      }),
    );
    type('Name of a new token', 'CircleCI');
    press('Create token');

    expect(
      await screen.findByRole('button', { name: 'Revoke CircleCI, ends in a1B2' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Could not create the token/)).toBeInTheDocument();
  });

  it('still shows that a token was revoked', async () => {
    const { api } = await openSettings();
    server.use(
      http.delete(`${one}/tokens/token-1`, () => {
        api.tokens = api.tokens.map((it) => ({ ...it, revokedAt: '2026-11-04T10:00:00Z' }));
        return HttpResponse.error();
      }),
    );
    press('Revoke GitHub Actions, ends in a1B2');
    press('Revoke token');

    expect(await screen.findByText('Revoked tokens (1)')).toBeInTheDocument();
  });
});

describe('an answer that is late', () => {
  it('does not bring back a deleted project', async () => {
    const { queryClient } = await openSettings();
    const { opened, open } = gate();
    server.use(
      http.get(
        '*/api/projects',
        async () => {
          await opened;
          return HttpResponse.json({ projects: [project] });
        },
        { once: true },
      ),
    );
    const late = queryClient.refetchQueries({ queryKey: queryKeys.projects, exact: true });
    deleteProject();
    expect(await screen.findByText('No projects yet')).toBeInTheDocument();

    open();
    await act(() => late);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText('No projects yet')).toBeInTheDocument();
  });

  it('does not bring back the settings from before a save', async () => {
    const { api, queryClient } = await openSettings();
    const before = { project: api.settings, defaultMaxDiffPixels: 20, readOnlyReason: null };
    const { opened, open } = gate();
    server.use(
      http.get(
        one,
        async () => {
          await opened;
          return HttpResponse.json(before);
        },
        { once: true },
      ),
    );
    const queryKey = queryKeys.projectSettings('project-1');
    const late = queryClient.refetchQueries({ queryKey });
    type('Name', 'Shop');
    press('Save changes');
    await screen.findByText('Saved');

    open();
    await act(() => late);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(box('Name')).toHaveValue('Shop');
  });
});

/** Holds every change until `open`, and refuses it then. */
function holdChanges() {
  const { opened, open } = gate();
  const sent: string[] = [];
  const hold = async ({ request }: { request: Request }) => {
    sent.push(request.method);
    await opened;
    return apiError(403, 'forbidden', 'no');
  };
  server.use(
    http.post(`${one}/tokens`, hold),
    http.patch(one, hold),
    http.delete(one, hold),
    http.delete(`${one}/tokens/:id`, hold),
  );
  return { sent, open };
}

describe('while a change is on its way', () => {
  it.each([
    ['token', 'Name of a new token', 'CircleCI', 'Creating…'],
    ['save', 'Name', 'Shop', 'Saving…'],
    ['deletion', /to confirm$/, 'acme/mobile', 'Deleting…'],
  ])('Enter sends no second %s', async (_what, name, value, busy) => {
    await openSettings();
    const { sent, open } = holdChanges();
    if (busy === 'Deleting…') press('Delete project…');
    type(name, value);
    fireEvent.submit(box(name));
    await screen.findByRole('button', { name: busy });
    fireEvent.submit(box(name));

    open();
    await screen.findByRole('alert');
    expect(sent).toHaveLength(1);
  });

  it('the dialog that asked about a token stays', async () => {
    await openSettings();
    const { open } = holdChanges();
    press('Revoke GitHub Actions, ends in a1B2');
    press('Revoke token');
    await screen.findByRole('button', { name: 'Revoking…' });

    press('Cancel');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    open();
    await screen.findByRole('alert');
    press('Cancel');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('nobody is asked whether to leave without saving', async () => {
    const { router } = await openSettings();
    const { open } = holdChanges();
    type('Name', 'Shop');
    press('Save changes');
    await screen.findByRole('button', { name: 'Saving…' });

    fireEvent.click(screen.getByRole('link', { name: 'Builds' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1');
    });
    open();
  });
});

describe('access that ends while something is typed', () => {
  const reason = 'changing this project needs write access to acme/mobile';

  it('shows what is stored, and gives back what was typed when it returns', async () => {
    const { api, refresh } = await openSettings();
    type('Name', 'Shop');
    type('Name of a new token', 'CircleCI');

    api.readOnlyReason = reason;
    await refresh();
    expect(await screen.findByText(new RegExp(reason))).toBeInTheDocument();
    expect(box('Name')).toHaveValue('Mobile app');
    expect(screen.queryByRole('textbox', { name: 'Name of a new token' })).toBeNull();

    api.readOnlyReason = null;
    press('Check again');
    await waitFor(() => {
      expect(box('Name')).toHaveValue('Shop');
    });
    expect(box('Name of a new token')).toHaveValue('CircleCI');
  });

  it('does not close a dialog under their hands', async () => {
    const { api, refresh } = await openSettings();
    press('Delete project…');
    type(/to confirm$/, 'acme/mob');

    api.readOnlyReason = reason;
    await refresh();
    await screen.findByText(new RegExp(reason));

    expect(box(/to confirm$/)).toHaveValue('acme/mob');
    press('Cancel');
    expect(screen.queryByRole('button', { name: 'Delete project…' })).not.toBeInTheDocument();
  });
});
