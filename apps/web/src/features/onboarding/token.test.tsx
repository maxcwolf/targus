import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { delay, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app/App.tsx';
import { createQueryClient } from '../../app/query-client.ts';
import { createAppRouter } from '../../app/router.tsx';
import { apiError, apiState, newProjectToken, server } from '../../test/msw.ts';
import { renderApp, type RenderedApp } from '../../test/render.tsx';

beforeEach(() => {
  apiState.features = { ...apiState.features, selfServeProjects: true };
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function createProject(): Promise<RenderedApp> {
  const app = renderApp('/new?installation=7');
  fireEvent.click(await screen.findByRole('button', { name: 'Create project for acme/web' }));
  await screen.findByLabelText('Project token');
  return app;
}

/** Whether closing the tab would be held up. */
function warnsBeforeUnload(): boolean {
  return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
}

describe('the token of a new project', () => {
  it('is shown at once, however long the lists take to be read again', async () => {
    renderApp('/new?installation=7');
    const create = await screen.findByRole('button', { name: 'Create project for acme/web' });
    server.use(
      http.get('*/api/installations', () => delay('infinite')),
      http.get('*/api/projects', () => delay('infinite')),
    );
    fireEvent.click(create);

    expect(await screen.findByLabelText('Project token')).toHaveTextContent(newProjectToken);
  });

  it('comes with commands for the branch the project has as its default', async () => {
    await createProject();

    const steps = screen.getByRole('region', { name: 'Send the first build' });
    expect(steps).toHaveTextContent('--app build/MyApp.app --base-branch trunk');
    expect(steps).toHaveTextContent('--storybook storybook-static --base-branch trunk');
  });

  it('is not left behind without asking', async () => {
    const { router } = await createProject();

    fireEvent.click(screen.getByRole('link', { name: 'Open the project' }));
    await screen.findByRole('dialog', { name: 'Leave without the project token?' });
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText('Project token')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Open the project' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave without it' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-acme-web');
    });
  });

  it('can be left once it has been copied', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { router } = await createProject();

    fireEvent.click(screen.getByRole('button', { name: 'Copy the project token' }));
    await screen.findByText('Copied');
    expect(writeText).toHaveBeenCalledWith(newProjectToken);
    fireEvent.click(screen.getByRole('link', { name: 'Open the project' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-acme-web');
    });
  });
});

describe('closing the tab', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('has the browser ask until the token has been copied', async () => {
    // Only the browser's own history, not the one in memory of the other tests, hears of this.
    window.history.replaceState(null, '', '/new?installation=7');
    render(<App router={createAppRouter()} queryClient={createQueryClient({ retry: false })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create project for acme/web' }));
    const token = await screen.findByLabelText('Project token');
    expect(warnsBeforeUnload()).toBe(true);

    fireEvent.copy(token);

    expect(warnsBeforeUnload()).toBe(false);
  });
});

describe('an error creating a project', () => {
  it('is shown under its own account only', async () => {
    apiState.installations = {
      ...apiState.installations,
      installations: [
        { installationId: 7, account: 'acme' },
        { installationId: 8, account: 'beta' },
      ],
    };
    server.use(
      http.post('*/api/installations/7/projects', () => apiError(409, 'conflict', 'refused')),
    );
    renderApp('/new?installation=7');
    fireEvent.click(await screen.findByRole('button', { name: 'Create project for acme/web' }));
    expect(await screen.findByText('refused')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'beta' }));

    await waitFor(() => {
      expect(screen.queryByText('refused')).not.toBeInTheDocument();
    });
  });
});
