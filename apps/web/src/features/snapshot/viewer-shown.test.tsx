import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mediaQuery } from '../../test/media.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const isOn = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';

async function openChanged(): Promise<void> {
  renderApp('/builds/build-12/snapshots/snap-changed?filter=all');
  await screen.findByRole('group', { name: 'Viewer mode' });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('1 up', () => {
  it('switches to the other capture with each further 1, as with s', async () => {
    await openChanged();
    press('1');
    expect(isOn('1 up')).toBe(true);
    expect(isOn('New')).toBe(true);
    press('1');
    expect(isOn('Baseline')).toBe(true);
    press('1');
    expect(isOn('New')).toBe(true);
    press('s');
    expect(isOn('Baseline')).toBe(true);
  });

  it('shows the new capture when Diff is turned on, which marks the changes on that', async () => {
    await openChanged();
    press('3');
    press('1');
    press('s');
    expect(screen.queryByRole('img', { name: 'Diff' })).not.toBeInTheDocument();

    press('3');
    expect(isOn('New')).toBe(true);
    expect(screen.getByRole('img', { name: 'Diff' })).toBeInTheDocument();

    // To compare them again is one key away, and turning Diff off does not move anything.
    press('s');
    press('3');
    expect(isOn('Diff')).toBe(false);
    expect(isOn('Baseline')).toBe(true);
  });
});

describe('a capture that scrolls in its card', () => {
  it('can have the focus of the keyboard at Fit too, under a name', async () => {
    apiState.snapshots = apiState.snapshots.map((snapshot) =>
      snapshot.id === 'snap-changed' ? { ...snapshot, width: 1179, height: 9000 } : snapshot,
    );
    await openChanged();
    const frames = screen.getAllByRole('group', { name: 'Capture, scrollable' });
    expect(frames).toHaveLength(2);
    expect(frames[0]).toHaveAttribute('tabindex', '0');
  });

  it('is not one more stop for Tab when all of it is in sight', async () => {
    await openChanged();
    expect(document.querySelector('.frame')).not.toHaveAttribute('tabindex');
  });
});

/** A window that is small until `widen`. */
function phone(): { widen: () => void } {
  const queries: MediaQueryList[] = [];
  let small = true;
  vi.spyOn(window, 'matchMedia').mockImplementation((media) => {
    const query = mediaQuery(media, small);
    queries.push(query);
    return query;
  });
  return {
    widen: () => {
      small = false;
      for (const query of queries) query.dispatchEvent(new Event('change'));
    },
  };
}

describe('on a phone', () => {
  it('has how the diff is drawn in a menu, and leaves the zoom to two fingers', async () => {
    phone();
    await openChanged();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).not.toBeInTheDocument();
    expect(button('Fit')).toBeInTheDocument();

    expect(screen.queryByRole('slider', { name: 'Diff opacity' })).not.toBeInTheDocument();
    fireEvent.click(button('Diff options'));
    const menu = within(screen.getByRole('menu', { name: 'Diff options' }));
    fireEvent.click(menu.getByRole('menuitemradio', { name: 'Strobe' }));
    fireEvent.click(menu.getByRole('menuitemradio', { name: '100%' }));

    const diff = screen.getByRole('img', { name: 'Diff' });
    expect(diff).toHaveClass('diff-strobe');
    expect(diff).toHaveStyle({ opacity: '1' });

    fireEvent.click(button('Diff'));
    expect(screen.queryByRole('button', { name: 'Diff options' })).not.toBeInTheDocument();
  });

  it('says who decided under the capture, not over it', async () => {
    phone();
    renderApp('/builds/build-12/snapshots/snap-approved?filter=all');
    const facts = await screen.findByRole('region', { name: 'Comparison' });
    expect(facts).toHaveTextContent(/Approved by octocat on /);
    expect(document.querySelector('.bar-title')).not.toHaveTextContent('octocat');
  });
});

describe('the list of stories', () => {
  it('is drawn on a phone only once it is asked for, or has room', async () => {
    const { widen } = phone();
    await openChanged();
    const list = (): HTMLElement | null =>
      screen.queryByRole('navigation', { name: 'Build snapshots' });
    expect(list()).not.toBeInTheDocument();

    fireEvent.click(button('Stories'));
    expect(list()).toBeInTheDocument();
    fireEvent.click(button('Close'));
    expect(list()).not.toBeInTheDocument();

    act(widen);
    expect(list()).toBeInTheDocument();
  });
});
