import type { Snapshot } from '@targus/core/browser';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hash } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { loadImages, renderApp } from '../../test/render.tsx';

const heading = (): HTMLElement => screen.getByRole('heading', { level: 1 });
const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};

/** Three changes, all unreviewed: Avatar, Button and Card. */
function threePending(): void {
  update('snap-approved', { review: 'pending', reviewedBy: null, reviewedAt: null });
}

function update(id: string, fields: Partial<Snapshot>): void {
  apiState.snapshots = apiState.snapshots.map((s) => (s.id === id ? { ...s, ...fields } : s));
}

async function openSnapshot(path: string): Promise<ReturnType<typeof renderApp>> {
  const app = renderApp(path);
  await screen.findByRole('group', { name: 'Viewer mode' });
  return app;
}

const isOn = (story: string): Promise<void> =>
  waitFor(() => {
    expect(heading()).toHaveTextContent(story);
  });

async function decide(key: 'a' | 'd', then: string): Promise<void> {
  loadImages();
  press(key);
  await isOn(then);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the review queue', () => {
  it('counts up to a fixed end, and k returns to the story just decided', async () => {
    threePending();
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    expect(screen.getByText('1 of 3')).toBeInTheDocument();

    await decide('a', 'Button : Primary');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    press('k');
    await isOn('Avatar : Large');
    expect(screen.getByRole('status', { name: 'Review' })).toHaveTextContent('Approved');
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
  });

  it('comes round to a story skipped earlier, then says the review is finished', async () => {
    threePending();
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    press('j');
    await isOn('Button : Primary');
    await decide('d', 'Card : Default');
    expect(screen.queryByText(/All changes reviewed/)).not.toBeInTheDocument();
    await decide('a', 'Avatar : Large');
    loadImages();
    press('a');

    expect(
      await screen.findByText('Approved Avatar / Large. All changes reviewed'),
    ).toBeInTheDocument();
    expect(screen.getByText('All changes reviewed:').parentElement).toHaveTextContent(
      'All changes reviewed: 2 approved, 1 denied.',
    );
    expect(document.querySelector('.banner-success')).toHaveTextContent('All changes reviewed');
    expect(screen.getByRole('link', { name: 'Go to build 12' })).toHaveAttribute(
      'href',
      '/builds/build-12?filter=changes',
    );
    press('Escape');
    await waitFor(() => {
      expect(router.state.location.href).toBe('/builds/build-12?filter=changes#snap-new');
    });
  });
});

describe('the stories in the review queue', () => {
  it('holds a review opened without a filter to its unreviewed stories', async () => {
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-changed');
    expect(screen.getByText('2 of 2')).toBeInTheDocument();

    await decide('a', 'Avatar : Large');
    expect(router.state.location.search).toEqual({ filter: 'unreviewed' });
    loadImages();
    press('a');
    await screen.findByText('Approved Avatar / Large. All changes reviewed');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
  });

  it('starts over with another filter', async () => {
    const { router } = await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    await decide('a', 'Button : Primary');
    void router.navigate({
      to: '/builds/$buildId/snapshots/$snapshotId',
      params: { buildId: 'build-12', snapshotId: 'snap-changed' },
      search: { filter: 'all' },
    });
    expect(await screen.findByText('2 of 4')).toBeInTheDocument();
  });
});

describe('a search in the review queue', () => {
  it('steps through its matches only, and is kept on the way back', async () => {
    threePending();
    const { router } = await openSnapshot(
      '/builds/build-12/snapshots/snap-new?filter=unreviewed&q=a',
    );
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find stories' }), {
      target: { value: 'card' },
    });
    // The story on screen stays in the list, so that it does not change under the reviewer.
    expect(await screen.findByText('1 of 2')).toBeInTheDocument();
    await decide('a', 'Card : Default');
    loadImages();
    press('a');
    await screen.findByText('Approved Card / Default');
    expect(screen.queryByText('All changes reviewed:')).not.toBeInTheDocument();
    press('Escape');
    await waitFor(() => {
      expect(router.state.location.href).toBe(
        '/builds/build-12?filter=unreviewed&q=card#snap-approved',
      );
    });
  });

  it('does not take back that the review is finished', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=unreviewed');
    await decide('a', 'Avatar : Large');
    loadImages();
    press('a');
    await screen.findByText('All changes reviewed:');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find stories' }), {
      target: { value: 'primary' },
    });
    expect(await screen.findByText('1 of 1')).toBeInTheDocument();
    expect(screen.getByText('All changes reviewed:')).toBeInTheDocument();
  });
});

describe('a decision that cannot be made yet', () => {
  it('says why, instead of losing the key press', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');
    const approve = screen.getByRole('button', { name: 'Approve' });
    fireEvent.pointerEnter(approve);
    expect(approve).toHaveAccessibleDescription('Waiting for the images to load');
    fireEvent.pointerLeave(approve);
    press('a');
    expect(screen.getByText('Waiting for the images to load')).toBeInTheDocument();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.error(screen.getByRole('img', { name: 'New' }));
    }
    fireEvent.click(approve);
    expect(screen.getByText('An image did not load: try it again first')).toBeInTheDocument();
    expect(apiState.calls).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    loadImages();
    // The diff is drawn over the new capture once that is there.
    loadImages();
    press('a');
    expect(await screen.findByText('Approved Button / Primary')).toBeInTheDocument();
  });

  it('is not offered as made on a story that takes none', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-unchanged?filter=all');
    const approve = screen.getByRole('button', { name: 'Approve' });
    expect(approve).toBeDisabled();
    expect(approve).toHaveAttribute('aria-pressed', 'false');
    expect(approve).not.toHaveClass('primary');
  });
});

describe('1 up on the next snapshot', () => {
  it('shows the new capture again, whatever side the last one was on', async () => {
    threePending();
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=unreviewed');
    press('1');
    loadImages();
    press('s');
    expect(screen.getByRole('img', { name: 'Baseline' })).toBeInTheDocument();
    await decide('a', 'Card : Default');
    expect(screen.getByRole('img', { name: 'New' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Baseline' })).not.toBeInTheDocument();
  });
});

describe('the next images', () => {
  it('are fetched once the ones on screen are there, the diffs included', async () => {
    const fetched: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(url: string) {
          fetched.push(url.replace('/api/images/', '').charAt(0));
        }
      },
    );
    threePending();
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    expect(fetched).toEqual([]);
    loadImages();
    // Its own image, then the new capture, the baseline and the diff of the next story.
    await waitFor(() => {
      expect(new Set(fetched)).toEqual(new Set(['1', '2', '3', '4']));
    });
    // Fetched is not seen: the next story still waits for its images to be on screen.
    press('j');
    await isOn('Button : Primary');
    press('a');
    expect(apiState.calls).toEqual([]);
    vi.unstubAllGlobals();
  });
});

describe('an image refused because the session has ended', () => {
  it('shows the signed-out notice', async () => {
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');
    apiState.signedIn = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.error(screen.getByRole('img', { name: 'New' }));
    }
    expect(await screen.findByRole('alert')).toHaveTextContent(/session/i);
  });
});

describe('going back to the build', () => {
  it('puts the reviewer back on the row they came from', async () => {
    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    await openSnapshot('/builds/build-12/snapshots/snap-approved?filter=all');
    press('Escape');
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('link', { name: 'Default' })).toHaveFocus();
    expect(scrolled.at(-1)).toContainElement(document.activeElement as HTMLElement);

    fireEvent.click(within(table).getByRole('link', { name: 'Body' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Back to build 12' }));
    const again = await screen.findByRole('table');
    expect(within(again).getByRole('link', { name: 'Body' })).toHaveFocus();
  });
});

describe('what the page says about a snapshot', () => {
  it('shows what the story threw, with a button to copy it', async () => {
    update('snap-error', { error: "TypeError: Cannot read 'items'\n  at LineChart" });
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText }, maxTouchPoints: 0 });
    await openSnapshot('/builds/build-11/snapshots/snap-error');

    expect(screen.getByLabelText('Render error')).toHaveTextContent("Cannot read 'items'");
    fireEvent.click(screen.getByRole('button', { name: 'Copy the error' }));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("TypeError: Cannot read 'items'\n  at LineChart");
    vi.unstubAllGlobals();
  });

  it('says why a story was skipped, and that a capture is blank', async () => {
    update('snap-unchanged', { state: 'skipped', imageHash: null, skipReason: 'filter' });
    update('snap-new', { blank: true });
    await openSnapshot('/builds/build-12/snapshots/snap-unchanged?filter=all');
    expect(screen.getByText(/The run was limited to other stories/)).toBeInTheDocument();
    expect(screen.getByText('No new image: this build skipped the story.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /^Large,/ }));
    expect(await screen.findByText(/one solid colour/)).toBeInTheDocument();
  });

  it('says that a change waits from an earlier build when this one left the story out', async () => {
    update('snap-changed', { skipReason: 'filter' });
    await openSnapshot('/builds/build-12/snapshots/snap-changed');
    expect(
      screen.getByText(/The run was limited to other stories\. It is shown as an earlier build/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });
});

describe('what the page says about a comparison', () => {
  it('hatches what the diff leaves out, on both captures, and counts what differs', async () => {
    update('snap-changed', {
      width: 1000,
      height: 2000,
      diffPixels: 1204,
      ignoredRegions: [{ x: 0, y: 1900, width: 500, height: 100 }],
    });
    await openSnapshot('/builds/build-12/snapshots/snap-changed?filter=all');
    const hatched = [...document.querySelectorAll('.ignored-region')];
    expect(hatched).toHaveLength(2);
    expect(hatched[1]).toHaveStyle({ left: '0%', top: '95%', width: '50%', height: '5%' });
    const facts = screen.getByRole('region', { name: 'Comparison' });
    expect(facts).toHaveTextContent('Difference: 1,204 pixels (1.23%)');
    expect(facts).toHaveTextContent('The diff leaves out 1 area, hatched in the images above.');
  });

  it('links the other variants of the story', async () => {
    const [first] = apiState.snapshots;
    if (!first) throw new Error('expected a snapshot');
    const dark = { ...first, id: 'snap-dark', variant: 'dark', imageHash: hash('e') };
    apiState.snapshots = [...apiState.snapshots, dark];
    await openSnapshot('/builds/build-12/snapshots/snap-new?filter=all');

    const variants = screen.getByRole('navigation', { name: 'Variants' });
    expect(within(variants).getByRole('link', { name: 'Default' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    fireEvent.click(within(variants).getByRole('link', { name: 'Dark' }));
    await isOn('Avatar : Large (Dark)');
    loadImages();
    press('a');
    expect(await screen.findByText('Approved Avatar / Large (Dark)')).toBeInTheDocument();
  });
});
