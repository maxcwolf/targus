import { act, fireEvent, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { project } from '../../test/fixtures.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

function buildRow(link: HTMLElement): HTMLElement {
  const row = link.closest('li');
  if (!row) throw new Error('build row missing');
  return row;
}

describe('ProjectsPage', () => {
  it('shows project cards with repo and org, linking to the builds page', async () => {
    renderApp('/');

    const link = await screen.findByRole('link', { name: 'Mobile app' });
    expect(link).toHaveAttribute('href', '/projects/project-1');
    const card = link.closest('li');
    expect(card).toHaveClass('project-card');
    expect(card).toHaveTextContent('acme/mobile');
    expect(card).toHaveTextContent('acme');
    const rail = screen.getByRole('navigation', { name: 'App' });
    expect(within(rail).getByRole('link', { name: 'Projects' })).toHaveClass('active');
    expect(within(rail).queryByRole('link', { name: 'Builds' })).not.toBeInTheDocument();
  });

  it('says so when there are no projects', async () => {
    server.use(http.get('*/api/projects', () => HttpResponse.json({ projects: [] })));
    renderApp('/');

    expect(await screen.findByText(/No projects yet/)).toBeInTheDocument();
  });

  it('says when projects may be missing, until a check finds them all', async () => {
    let checks = 0;
    server.use(
      http.get('*/api/projects', () => {
        checks += 1;
        return HttpResponse.json(
          checks === 1 ? { projects: [], incomplete: true } : { projects: [project] },
        );
      }),
    );
    renderApp('/');

    const notice = await screen.findByText(/Some projects may be missing/);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(await screen.findByRole('link', { name: 'Mobile app' })).toBeInTheDocument();
    expect(notice).not.toBeInTheDocument();
  });
});

describe('BuildsPage', () => {
  it('shows each build with status, branch, sha and PR links, and the change summary', async () => {
    renderApp(`/projects/${project.id}`);

    expect(await screen.findByRole('heading', { name: 'Mobile app' })).toBeInTheDocument();
    const buildLink = await screen.findByRole('link', { name: 'Build 12' });
    expect(buildLink).toHaveAttribute('href', '/builds/build-12');
    const row = buildRow(buildLink);
    const cells = within(row);
    expect(cells.getByRole('status', { name: 'Build status' })).toHaveTextContent('Pending review');
    expect(cells.getByText('feature/buttons')).toBeInTheDocument();
    expect(cells.getByRole('link', { name: 'PR #34' })).toHaveAttribute(
      'href',
      'https://github.com/acme/mobile/pull/34',
    );
    expect(cells.getByRole('link', { name: 'abcdef1' })).toHaveAttribute(
      'href',
      'https://github.com/acme/mobile/commit/abcdef1234567890abcdef1234567890abcdef12',
    );
    expect(cells.getByText('3 changes (1 new), 1 removed')).toBeInTheDocument();
    expect(cells.getByText('4 snapshots')).toBeInTheDocument();
    expect(row).toHaveTextContent('2026');
    expect(cells.getByText('iOS')).toBeInTheDocument();
  });

  it('says of a first build that it is one, and not that all of it changed', async () => {
    const [newest, ...others] = apiState.builds;
    if (!newest) throw new Error('expected a build');
    apiState.builds = [{ ...newest, firstBuild: true }, ...others];
    renderApp(`/projects/${project.id}`);

    const row = buildRow(await screen.findByRole('link', { name: 'Build 12' }));
    expect(within(row).getByText('First build, 1 removed')).toBeInTheDocument();
    expect(row).not.toHaveTextContent(/changes|new/);
  });

  it('shows the failed main build with its error count and no PR', async () => {
    renderApp(`/projects/${project.id}`);

    const row = buildRow(await screen.findByRole('link', { name: 'Build 11' }));
    expect(within(row).getByRole('status', { name: 'Build status' })).toHaveTextContent('Failed');
    expect(within(row).getByText('0 changes, 1 unstable, 1 error')).toHaveClass('has-error');
    expect(within(row).getByText('2 snapshots')).toBeInTheDocument();
    expect(within(row).queryByRole('link', { name: /PR/ })).not.toBeInTheDocument();
  });
});

describe('BuildsPage edge cases', () => {
  it('shows not found for a project the reviewer cannot see', async () => {
    renderApp('/projects/unknown');

    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });

  it('says so when a project has no builds', async () => {
    server.use(http.get('*/api/projects/:id/builds', () => HttpResponse.json({ builds: [] })));
    renderApp(`/projects/${project.id}`);

    const steps = await screen.findByRole('region', { name: 'No builds yet' });
    expect(steps).toHaveTextContent('acme/mobile');
    expect(steps).toHaveTextContent(`export TARGUS_API_URL=${globalThis.location.origin}`);
    expect(steps).toHaveTextContent('npx @targus/cli init');
    expect(steps).toHaveTextContent('npx targus run');
    expect(within(steps).getAllByRole('button', { name: /^Copy the/ })).toHaveLength(3);
    expect(within(steps).getByRole('link', { name: 'quickstart' })).toHaveAttribute(
      'href',
      'https://github.com/maxcwolf/targus/blob/main/docs/guide/quickstart.md',
    );
    expect(screen.getByRole('link', { name: "project's settings" })).toHaveAttribute(
      'href',
      `/projects/${project.id}/settings`,
    );
  });

  it('shows the error when the builds request fails', async () => {
    server.use(
      http.get('*/api/projects/:id/builds', () =>
        apiError(403, 'forbidden', "You're not a member of acme"),
      ),
    );
    renderApp(`/projects/${project.id}`);

    expect(await screen.findByRole('alert')).toHaveTextContent("You're not a member of acme");
  });
});

describe('builds that have no results', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the list again until the build that is uploading has finished', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: 60_000 });
    const counts = { unchanged: 0, changed: 0, new: 0, removed: 0, unstable: 0, error: 0 };
    const summary = { conclusion: null, pendingCount: 0, deniedCount: 0, errorCount: 0 };
    const createdAt = new Date(0).toISOString();
    const [newest, older] = apiState.builds;
    let answers = 0;
    server.use(
      http.get('*/api/projects/:id/builds', () => {
        answers += 1;
        if (answers > 1) return undefined;
        return HttpResponse.json({
          builds: [
            {
              build: { ...newest, status: 'in_progress', createdAt },
              summary: { ...summary, status: 'in_progress' },
              counts,
            },
            {
              build: { ...older, abandonedAt: createdAt, target: 'ipad' },
              summary: { ...summary, status: 'failed' },
              counts,
            },
          ],
        });
      }),
    );
    renderApp(`/projects/${project.id}`);

    expect(await screen.findByText('Capturing…')).toBeInTheDocument();
    expect(screen.getByText('The run did not finish')).toBeInTheDocument();
    expect(screen.getByText('ipad')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(await screen.findByText('3 changes (1 new), 1 removed')).toBeInTheDocument();
    expect(screen.queryByText('Capturing…')).not.toBeInTheDocument();
  });
});
