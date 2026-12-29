import { fireEvent, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { prBuild } from '../../test/fixtures.ts';
import { apiState, server, withSummary } from '../../test/msw.ts';
import { setQuarantined } from '../../test/quarantine-api.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const row = (story: string): Element | null | undefined =>
  [...document.querySelectorAll('.story-link')]
    .find((link) => link.textContent.includes(story))
    ?.closest('tr');

describe('a build with quarantined stories', () => {
  it('counts them, says who, when and why, and leaves them out of the changes', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    renderApp('/builds/build-12');

    expect(
      await screen.findByText('1 change awaiting review, 1 removed, 1 quarantined snapshot'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '1 Unreviewed' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 of 2 reviewed' })).toBeInTheDocument();
    expect(row('Primary')).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: '1 Quarantined' }));

    expect(
      await screen.findByText(/^Changes and errors of quarantined stories do not hold/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All quarantined stories' })).toHaveAttribute(
      'href',
      '/projects/project-1/quarantine',
    );
    expect(row('Primary')).toHaveTextContent('Quarantined');
    expect(row('Primary')).toHaveTextContent(
      /Quarantined by octocat on Nov 3, 2026, .*: Its clock runs/,
    );
  });

  it('does not open on an error that is set aside', async () => {
    setQuarantined('snap-error', 'Fails to load now and then');
    renderApp('/builds/build-11');
    expect(await screen.findByRole('button', { name: '1 Quarantined' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Errors/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Snapshots/, pressed: true })).toBeInTheDocument();
  });

  it('has no such filter while there are none', async () => {
    renderApp('/builds/build-12');
    await screen.findByRole('button', { name: '2 Unreviewed' });
    expect(screen.queryByRole('button', { name: /Quarantined/ })).not.toBeInTheDocument();
  });
});

describe('a build that was counted before a quarantine', () => {
  it('is read again', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    let reads = 0;
    server.use(
      http.get('*/api/builds/build-12', () => {
        reads += 1;
        const counted = withSummary(prBuild);
        const counts = { ...counted.counts, quarantined: 0 };
        return HttpResponse.json(reads === 1 ? { ...counted, counts } : counted);
      }),
    );
    renderApp('/builds/build-12');
    expect(
      await screen.findByText(/awaiting review, 1 removed, 1 quarantined snapshot$/),
    ).toBeVisible();
    expect(reads).toBe(2);
  });

  it('is read again when another story was quarantined then', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    let reads = 0;
    server.use(
      http.get('*/api/builds/build-12', () => {
        reads += 1;
        const counted = withSummary(prBuild);
        const summary = { ...counted.summary, status: 'failed', errorCount: 1, pendingCount: 0 };
        const counts = { ...counted.counts, error: 1, changed: 0, new: 0 };
        return HttpResponse.json(reads === 1 ? { ...counted, summary, counts } : counted);
      }),
    );
    renderApp('/builds/build-12');
    expect(
      await screen.findByText(/^1 change awaiting review, .* 1 quarantined snapshot$/),
    ).toBeVisible();
    expect(reads).toBe(2);
  });
});

describe('reviewing a build with quarantined stories', () => {
  it('is done once the others are reviewed', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    renderApp('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    await screen.findByRole('group', { name: 'Viewer mode' });
    loadImages();
    fireEvent.keyDown(window, { key: 'a' });

    expect(await screen.findByText(/All changes reviewed/)).toBeInTheDocument();
    expect(apiState.snapshots.find(({ id }) => id === 'snap-changed')?.review).toBe('pending');
  });

  it('keeps a story in quarantine when its change is approved', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
    await screen.findByRole('group', { name: 'Viewer mode' });
    loadImages();
    fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));

    expect(await screen.findByText(/^Approved/)).toBeInTheDocument();
    expect(screen.getByText('Its clock runs')).toBeInTheDocument();
  });
});

describe('the builds page', () => {
  it('leads to the quarantined stories when there are some', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    renderApp('/projects/project-1');
    const link = await screen.findByRole('link', { name: '1 quarantined story' });
    expect(link).toHaveAttribute('href', '/projects/project-1/quarantine');
    expect(link.parentElement).toHaveTextContent('1 quarantined story does not hold checks back.');
  });

  it('counts them', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    setQuarantined('snap-error', 'Fails to load');
    renderApp('/projects/project-1');
    const link = await screen.findByRole('link', { name: '2 quarantined stories' });
    expect(link.parentElement).toHaveTextContent('do not hold');
  });
});
