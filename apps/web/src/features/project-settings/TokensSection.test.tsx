import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from '../../api-client/index.ts';
import { apiError, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';
import {
  createdToken,
  projectToken,
  type SettingsState,
  stubSettingsApi,
} from '../../test/settings-api.ts';

const tokens = '*/api/projects/project-1/tokens';

/** The Tokens part of the settings page, on the stub API. */
async function openTokens(state: Partial<SettingsState> = {}) {
  const api = stubSettingsApi(state);
  const { queryClient } = renderApp('/projects/project-1/settings');
  const section = within(await screen.findByRole('region', { name: 'Tokens' }));
  await waitFor(() => {
    expect(section.queryByText('Loading tokens…')).not.toBeInTheDocument();
  });
  const heading = section.getByRole('heading', { name: 'Tokens' });
  return { api, section, heading, queryClient };
}

type Section = Awaited<ReturnType<typeof openTokens>>['section'];

function create(section: Section, name: string): void {
  fireEvent.change(section.getByRole('textbox', { name: 'Name of a new token' }), {
    target: { value: name },
  });
  fireEvent.click(section.getByRole('button', { name: 'Create token' }));
}

describe('the list of tokens', () => {
  it('says when each was used, and folds away the revoked ones', async () => {
    const { section } = await openTokens({
      tokens: [
        projectToken({ id: 'new', name: 'CircleCI', hint: null, createdBy: null }),
        projectToken({ id: 'used', name: 'GitHub Actions', lastUsedAt: '2026-11-03T12:00:00Z' }),
        projectToken({ id: 'old', name: 'Laptop', revokedAt: '2026-11-04T12:00:00Z' }),
      ],
    });

    const [unused, used, ...more] = within(
      section.getByRole('list', { name: 'Tokens' }),
    ).getAllByRole('listitem');
    expect(more).toEqual([]);
    expect(unused).toHaveTextContent(/^CircleCI Never used\. Created Nov 1, 2026, [^b]*Revoke$/);
    expect(used).toHaveTextContent(/a1B2.*Last used around Nov 3, 2026.* by octocat\./);
    expect(section.getByText('Revoked tokens (1)')).toBeInTheDocument();
    expect(section.getByText(/^Revoked Nov 4, 2026/)).toBeInTheDocument();
    expect(section.queryByRole('button', { name: 'Revoke Laptop' })).not.toBeInTheDocument();
  });

  it('has the two lines that set the address and a token, whatever was built', async () => {
    const { section } = await openTokens();

    expect(section.getByText(/^export TARGUS_API_URL=/)).toHaveTextContent(
      `export TARGUS_API_URL=${globalThis.location.origin} read -rs TARGUS_TOKEN && export TARGUS_TOKEN`,
    );
    expect(
      section.getByRole('button', { name: 'Copy the address and the token' }),
    ).toBeInTheDocument();
  });

  it('says what it means to have none', async () => {
    const { section } = await openTokens({ tokens: [] });

    expect(section.getByText('CI cannot publish builds without one.')).toBeInTheDocument();
  });

  it('leaves the rest of the page usable when it cannot be loaded', async () => {
    stubSettingsApi();
    server.use(
      http.get(tokens, () => apiError(500, 'internal', 'Internal Server Error'), { once: true }),
    );
    renderApp('/projects/project-1/settings');

    const section = within(await screen.findByRole('region', { name: 'Tokens' }));
    expect(await section.findByRole('alert')).toHaveTextContent(
      'Could not load the tokens: something went wrong on the server.',
    );
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    expect(document.title).toBe('Settings · Mobile app · targus');

    fireEvent.click(section.getByRole('button', { name: 'Try again' }));
    expect(await section.findByText('GitHub Actions')).toBeInTheDocument();
    expect(section.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('two tokens of the same name', () => {
  it('are told apart, also by a screen reader', async () => {
    const twin = { name: 'GHA', createdBy: null };
    const { section } = await openTokens({
      tokens: [
        projectToken({ ...twin, id: 'new', hint: 'zzzz' }),
        projectToken({ ...twin, id: 'old', hint: null }),
      ],
    });

    const buttons = section.getAllByRole('button', { name: /^Revoke/ });
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Revoke GHA, ends in zzzz',
      'Revoke GHA',
    ]);
  });
});

/** The clipboard, which jsdom has none of. */
const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());

describe('a new token', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { clipboard: { writeText } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    writeText.mockClear();
  });

  it('is shown once, with a button to copy it, until it is stored', async () => {
    const { api, section, heading } = await openTokens();
    create(section, ' CircleCI ');

    expect(await section.findByRole('heading', { name: /“CircleCI” created/ })).toHaveFocus();
    expect(api.calls).toEqual([['POST token', 'CircleCI']]);
    expect(section.getByLabelText('Project token')).toHaveTextContent(createdToken);
    fireEvent.click(section.getByRole('button', { name: 'Copy the project token' }));
    expect(await section.findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(createdToken);
    // Nothing on the page can push it away before then.
    expect(section.queryByRole('button', { name: 'Create token' })).not.toBeInTheDocument();
    expect(
      await section.findByRole('button', { name: 'Revoke CircleCI, ends in 3210' }),
    ).toBeInTheDocument();

    fireEvent.click(section.getByRole('button', { name: 'I have stored it' }));
    expect(await section.findByRole('textbox')).toHaveValue('');
    expect(screen.queryByText(createdToken)).not.toBeInTheDocument();
    expect(heading).toHaveFocus();
  });

  it('stays on the page when the reviewer loses write access meanwhile', async () => {
    const { api, section, queryClient } = await openTokens();
    create(section, 'CircleCI');
    await section.findByLabelText('Project token');

    api.readOnlyReason = 'changing this project needs write access';
    await queryClient.invalidateQueries({ queryKey: queryKeys.projectSettings('project-1') });

    expect(await screen.findByText(/needs write access/)).toBeInTheDocument();
    expect(section.getByLabelText('Project token')).toHaveTextContent(createdToken);
  });
});

describe('a new token nobody copied', () => {
  it('and settings nobody saved are asked about one after the other', async () => {
    const { section } = await openTokens();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Shop' } });
    create(section, 'CircleCI');
    await section.findByLabelText('Project token');

    fireEvent.click(screen.getByRole('link', { name: 'Builds' }));
    await screen.findByRole('dialog', { name: 'Leave without saving?' });
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    await screen.findByRole('dialog', { name: 'Leave without the project token?' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Leave without it' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: /Builds|Mobile app/ }),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is not left behind without asking', async () => {
    const { section } = await openTokens();
    create(section, 'CircleCI');
    await section.findByLabelText('Project token');

    fireEvent.click(screen.getByRole('link', { name: 'Builds' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stay' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(section.getByLabelText('Project token')).toHaveTextContent(createdToken);
  });

  it('does not keep the reviewer on the page of a project they deleted', async () => {
    const { section } = await openTokens();
    create(section, 'CircleCI');
    await section.findByLabelText('Project token');

    fireEvent.click(screen.getByRole('button', { name: 'Delete project…' }));
    fireEvent.change(screen.getByRole('textbox', { name: /to confirm$/ }), {
      target: { value: 'acme/mobile' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }));

    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
  });
});

describe('a token that is not made', () => {
  it('needs a name', async () => {
    const { api, section } = await openTokens();
    create(section, ' ');

    const name = section.getByRole('textbox');
    expect(name).toBeInvalid();
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription(/^Enter a name/);
    expect(api.calls).toEqual([]);
  });

  it('says why there is none when it could not be made', async () => {
    const { section } = await openTokens();
    server.use(http.post(tokens, () => apiError(403, 'forbidden', 'GitHub did not answer')));
    create(section, 'CircleCI');

    expect(await section.findByRole('alert')).toHaveTextContent(
      'Could not create the token: GitHub did not answer',
    );
    expect(section.getByRole('textbox')).toHaveValue('CircleCI');
  });
});

describe('revoking a token', () => {
  const ask = (section: Section) => {
    fireEvent.click(section.getByRole('button', { name: 'Revoke GitHub Actions, ends in a1B2' }));
    return within(screen.getByRole('dialog', { name: 'Revoke “GitHub Actions”?' }));
  };

  it('asks first, then says that it is done', async () => {
    const { api, section, heading } = await openTokens();
    const dialog = ask(section);
    expect(dialog.getByText('Ends in a1B2. Never used.')).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.calls).toEqual([]);

    fireEvent.click(ask(section).getByRole('button', { name: 'Revoke token' }));

    expect(await section.findByText('“GitHub Actions” is revoked.')).toBeInTheDocument();
    expect(api.calls).toEqual([['DELETE token', 'token-1']]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(heading).toHaveFocus();
    expect(await section.findByText('Revoked tokens (1)')).toBeInTheDocument();
  });

  it('says why when it fails', async () => {
    const { section } = await openTokens();
    server.use(http.delete(`${tokens}/token-1`, () => apiError(404, 'not_found', 'no token')));
    const dialog = ask(section);
    fireEvent.click(dialog.getByRole('button', { name: 'Revoke token' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'Could not revoke the token: no token',
    );
  });
});
