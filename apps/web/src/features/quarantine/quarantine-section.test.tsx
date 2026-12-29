import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http } from 'msw';
import { describe, expect, it } from 'vitest';

import { apiError, apiState, server, steady } from '../../test/msw.ts';
import { setQuarantined, stubQuarantineApi } from '../../test/quarantine-api.ts';
import { renderApp } from '../../test/render.tsx';

/** The Quarantine section of a snapshot's page, on an API that can quarantine. */
async function openSection(snapshotId: string, build = 'build-12') {
  stubQuarantineApi();
  const app = renderApp(`/builds/${build}/snapshots/${snapshotId}?filter=all`);
  const section = within(await screen.findByRole('region', { name: 'Quarantine' }));
  return { app, section };
}

type Section = Awaited<ReturnType<typeof openSection>>['section'];

function ask(section: Section): HTMLElement {
  fireEvent.click(section.getByRole('button', { name: 'Quarantine…' }));
  return screen.getByRole('textbox', { name: 'Reason' });
}

const send = (): void => {
  fireEvent.click(screen.getByRole('button', { name: 'Quarantine story' }));
};

const badges = (): HTMLElement | null => document.querySelector('.snapshot-bar .meta');

describe('quarantining a story', () => {
  it('asks for a reason, then says who did it, when and why', async () => {
    const { section } = await openSection('snap-changed');
    const reason = ask(section);
    expect(reason).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Quarantine this story?' })).toHaveTextContent(
      'Button / Primary will still be captured',
    );
    fireEvent.change(reason, { target: { value: '  Its clock runs  ' } });
    send();

    expect(await section.findByText('Its clock runs')).toBeInTheDocument();
    expect(section.getByText(/^Quarantined by octocat on Nov 3, 2026/)).toBeInTheDocument();
    expect(section.getByRole('heading', { name: 'Quarantined' })).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(badges()).toHaveTextContent('Quarantined');
    expect(apiState.calls).toEqual(['PUT /api/snapshots/snap-changed/quarantine Its clock runs']);
  });

  it('does nothing without a reason, and says that it needs one', async () => {
    const { section } = await openSection('snap-changed');
    const reason = ask(section);
    fireEvent.change(reason, { target: { value: '   ' } });
    send();

    expect(reason).toHaveAccessibleDescription(/^Say why, so others know what it waits for\./);
    expect(reason).toHaveFocus();
    expect(apiState.calls).toEqual([]);
  });

  it('keeps what was typed when it fails, and stays open until the answer is there', async () => {
    const { section } = await openSection('snap-changed');
    server.use(
      http.put('*/api/snapshots/:id/quarantine', async () => {
        await delay(20);
        return apiError(409, 'conflict', 'try again');
      }),
    );
    const reason = ask(section);
    fireEvent.change(reason, { target: { value: 'Its clock runs' } });
    send();
    expect(await screen.findByRole('button', { name: 'Quarantining…' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.submit(reason);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not quarantine the story: try again',
    );
    expect(reason).toHaveValue('Its clock runs');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    ask(section);
    expect(screen.queryByText(/try again/)).not.toBeInTheDocument();
  });
});

/** Gives the story of `snap-changed` a dark and a large variant in its build. */
function addVariants(): void {
  const story = apiState.snapshots.find(({ id }) => id === 'snap-changed');
  if (!story) throw new Error('story missing');
  const variants = ['dark', 'ax5'].map((variant) => ({ ...story, id: `snap-${variant}`, variant }));
  apiState.snapshots = [...apiState.snapshots, ...variants];
}

describe('a story with several variants', () => {
  it('is quarantined in all of them unless told otherwise, and released in all', async () => {
    addVariants();
    const { section } = await openSection('snap-dark');
    const reason = ask(section);
    expect(screen.getByRole('dialog')).toHaveTextContent('Button / Primary (Dark) will still be');
    expect(
      screen.getByRole('checkbox', {
        name: 'Its other variants too: Default, Text size AX5',
      }),
    ).toBeChecked();
    fireEvent.change(reason, { target: { value: 'Its clock runs' } });
    send();

    expect(
      await section.findByText(/, in Default, Dark, Text size AX5\. The story is still captured/),
    ).toBeInTheDocument();
    fireEvent.click(section.getByRole('button', { name: 'Release' }));
    fireEvent.click(section.getByRole('button', { name: 'Release 3 variants' }));

    expect(await section.findByRole('button', { name: 'Quarantine…' })).toBeInTheDocument();
    expect(apiState.snapshots.some(({ quarantine }) => quarantine !== undefined)).toBe(false);
    expect(apiState.calls).toEqual([
      'PUT /api/snapshots/snap-dark/quarantine Its clock runs in all variants',
      'DELETE /api/snapshots/snap-dark/quarantine',
    ]);
  });

  it('can be quarantined in the one that is shown', async () => {
    addVariants();
    const { section } = await openSection('snap-dark');
    fireEvent.change(ask(section), { target: { value: 'Only in dark' } });
    fireEvent.click(screen.getByRole('checkbox'));
    send();

    expect(await section.findByText('Only in dark')).toBeInTheDocument();
    expect(section.queryByText(/Text size AX5/)).not.toBeInTheDocument();
    expect(apiState.calls).toEqual(['PUT /api/snapshots/snap-dark/quarantine Only in dark']);
  });
});

describe('the reason of a quarantine', () => {
  it('can be changed by whoever gave it', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    const { section } = await openSection('snap-changed');
    fireEvent.click(section.getByRole('button', { name: 'Edit reason' }));
    const reason = screen.getByRole('textbox', { name: 'Reason' });
    expect(reason).toHaveValue('Its clock runs');
    fireEvent.change(reason, { target: { value: 'See issue 4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save reason' }));

    expect(await section.findByText('See issue 4')).toBeInTheDocument();
    expect(section.getByRole('heading', { name: 'Quarantined' })).toHaveFocus();
    expect(section.queryByRole('status')).not.toBeInTheDocument();
  });

  it('cannot be changed by others, who are told when somebody was faster', async () => {
    const { section } = await openSection('snap-changed');
    const reason = ask(section);
    // Meanwhile, in another browser.
    setQuarantined('snap-changed', 'Fails now and then', 'hubot');
    fireEvent.change(reason, { target: { value: 'Its clock runs' } });
    send();

    expect(await section.findByRole('status')).toHaveTextContent(
      'hubot had quarantined it already, so that reason stays.',
    );
    expect(section.getByText('Fails now and then')).toBeInTheDocument();
    expect(section.queryByRole('button', { name: 'Edit reason' })).not.toBeInTheDocument();
  });
});

describe('a story that is gone', () => {
  it('is not offered to be quarantined', async () => {
    renderApp('/builds/build-12/snapshots/snap-removed?filter=all');
    await screen.findByRole('region', { name: 'History' });
    expect(screen.queryByRole('region', { name: 'Quarantine' })).not.toBeInTheDocument();
  });
});

describe('releasing a story', () => {
  it('asks once more, and then the story counts again', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    const { section } = await openSection('snap-changed');
    fireEvent.click(section.getByRole('button', { name: 'Release' }));
    fireEvent.click(section.getByRole('button', { name: 'Release story' }));

    expect(await section.findByRole('button', { name: 'Quarantine…' })).toBeInTheDocument();
    expect(section.getByRole('heading', { name: 'Quarantine' })).toHaveFocus();
    expect(badges()).not.toHaveTextContent('Quarantined');
    expect(apiState.calls).toEqual(['DELETE /api/snapshots/snap-changed/quarantine']);
  });

  it('says why it failed', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    const { section } = await openSection('snap-changed');
    server.use(
      http.delete('*/api/snapshots/:id/quarantine', () => apiError(409, 'conflict', 'try again')),
    );
    fireEvent.click(section.getByRole('button', { name: 'Release' }));
    fireEvent.click(section.getByRole('button', { name: 'Release story' }));

    expect(await section.findByRole('alert')).toHaveTextContent(
      'Could not release the story: try again',
    );
    expect(section.getByText('Its clock runs')).toBeInTheDocument();
  });
});

describe('the hint that a story looks flaky', () => {
  it('says how often it was unstable or went back, with a mark in the bar', async () => {
    apiState.flakiness = { ...steady, unstable: 3, returned: 1 };
    const { section, app } = await openSection('snap-changed');

    expect(await section.findByText('This story looks flaky.')).toBeInTheDocument();
    expect(
      section.getByText(
        /In its last 20 captures it was unstable 3 times and went back to an earlier look once\./,
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Looks flaky' }));
    await waitFor(() => {
      expect(app.router.state.location.hash).toBe('quarantine');
    });
    expect(app.router.state.location.search).toEqual({ filter: 'all' });
  });

  it('is not given for a single sign', async () => {
    apiState.flakiness = { ...steady, returned: 1 };
    const { section } = await openSection('snap-changed');
    await screen.findByRole('region', { name: 'History' });
    expect(section.getByText('Keep a flaky story from holding checks back.')).toBeInTheDocument();
    expect(screen.queryByText(/looks flaky/i)).not.toBeInTheDocument();
  });

  it('tells of a quarantined story whether it is steady again', async () => {
    setQuarantined('snap-changed', 'Its clock runs');
    const { section } = await openSection('snap-changed');
    expect(
      await section.findByText(/It has not differed from its baseline in its last 20 captures\./),
    ).toBeInTheDocument();
    expect(section.getByRole('link', { name: 'All quarantined stories' })).toHaveAttribute(
      'href',
      '/projects/project-1/quarantine',
    );
  });
});
