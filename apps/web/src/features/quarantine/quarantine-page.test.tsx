import { fireEvent, screen, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';

import { apiError, apiState, server } from '../../test/msw.ts';
import { setQuarantined, stubQuarantineApi } from '../../test/quarantine-api.ts';
import { renderApp } from '../../test/render.tsx';

const page = '/projects/project-1/quarantine';

async function openRows(): Promise<HTMLElement[]> {
  stubQuarantineApi();
  renderApp(page);
  const list = await screen.findByRole('list', { name: 'Quarantined stories' });
  return within(list).getAllByRole('listitem');
}

function release(row: HTMLElement): void {
  fireEvent.click(within(row).getByRole('button', { name: 'Release' }));
  fireEvent.click(within(row).getByRole('button', { name: 'Release story' }));
}

describe('QuarantinePage', () => {
  it('lists each story with who, when, why and where it last differed', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    setQuarantined('snap-error', 'Fails to load now and then');
    const [changed, error] = await openRows();

    expect(changed).toHaveTextContent('Button / Primary');
    expect(changed).toHaveTextContent('Its clock runs');
    expect(changed).toHaveTextContent('Quarantined by octocat on Nov 3, 2026');
    expect(changed).toHaveTextContent(/Last differed in build 12 on Nov 2, 2026.*Changed/);
    expect(screen.getByRole('link', { name: 'Button / Primary' })).toHaveAttribute(
      'href',
      '/builds/build-12/snapshots/snap-changed?filter=all',
    );
    expect(error).toHaveTextContent(/Last differed in build 11 on Nov 1, 2026.*Error/);
  });

  it('names the target it last differed in, which another one knows nothing of', async () => {
    apiState.builds = apiState.builds.map((build) => ({ ...build, target: 'ipad' }));
    setQuarantined('snap-new', 'Its clock runs');
    const [row] = await openRows();

    expect(row).toHaveTextContent(/since it was new in build 12 \(ipad\) on Nov 2, 2026/);
  });

  it('shows variants that were quarantined together as one story, with when it was steady', async () => {
    const [first] = apiState.snapshots.filter(({ id }) => id === 'snap-new');
    if (!first) throw new Error('story missing');
    apiState.snapshots = [...apiState.snapshots, { ...first, id: 'snap-dark', variant: 'dark' }];
    setQuarantined('snap-new', 'Its clock runs');
    setQuarantined('snap-dark', 'Its clock runs');
    const rows = await openRows();
    const [row] = rows;
    if (!row) throw new Error('row missing');

    expect(rows).toHaveLength(1);
    expect(row).toHaveTextContent('Variants: Default, Dark');
    expect(row).toHaveTextContent(/Has not differed since it was new in build 12 on Nov 2, 2026/);
    fireEvent.click(within(row).getByRole('button', { name: 'Release' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Release 2 variants' }));
    expect(await screen.findByText('No quarantined stories')).toBeInTheDocument();
  });
});

describe('the issue in the reason of a quarantine', () => {
  const issue = 'https://github.com/acme/mobile/issues/7';

  it.each([
    ['the list of quarantined stories', page],
    ['the build', '/builds/build-12?filter=quarantined'],
    ['the snapshot', '/builds/build-12/snapshots/snap-changed?filter=all'],
  ])('is a link in %s', async (_where, path) => {
    setQuarantined('snap-changed', `Its clock runs, see ${issue}.`);
    stubQuarantineApi();
    renderApp(path);

    const link = await screen.findByRole('link', { name: issue });
    expect(link).toHaveAttribute('href', issue);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });
});

describe('releasing on the QuarantinePage', () => {
  it('releases a story, which leaves the list, and gives its heading focus', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    const [row] = await openRows();
    if (!row) throw new Error('row missing');
    release(row);

    expect(await screen.findByText('Button / Primary is released.')).toBeInTheDocument();
    expect(screen.getByText('No quarantined stories')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Quarantine' })).toHaveFocus();
    expect(apiState.calls).toEqual(['DELETE /api/snapshots/snap-changed/quarantine']);
  });

  it('keeps a story it could not release, and says why', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    const [row] = await openRows();
    if (!row) throw new Error('row missing');
    server.use(
      http.delete('*/api/snapshots/:id/quarantine', () => apiError(409, 'conflict', 'try again')),
    );
    release(row);

    expect(await within(row).findByRole('alert')).toHaveTextContent(
      'Could not release the story: try again',
    );
  });

  it('is not there for a project of another org', async () => {
    server.use(
      http.get('*/api/projects/:projectId/quarantine', () =>
        apiError(404, 'not_found', 'No project'),
      ),
    );
    renderApp(page);
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
  });
});
