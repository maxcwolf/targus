import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { loadImages, renderApp } from '../test/render.tsx';

const told = (): string | null => screen.getByTestId('announcer').textContent;
const press = (key: string): void => {
  fireEvent.keyDown(window, { key });
};

/** What it is told after `before`. */
async function next(before: string | null): Promise<string | null> {
  await waitFor(() => {
    expect(told()).not.toBe(before);
  });
  return told();
}

describe('what a screen reader is told', () => {
  it('names the snapshot now on screen, after a step and after a decision', async () => {
    renderApp('/builds/build-12/snapshots/snap-new?filter=unreviewed');
    await screen.findByRole('heading', { name: 'Avatar : Large' });
    expect(told()).toBe('');

    press('j');
    expect(await next('')).toBe('Button : Primary, Changed, Unreviewed, 2 of 2');
    press('k');
    expect(await next(told())).toBe('Avatar : Large, New, Unreviewed, 1 of 2');

    loadImages();
    press('a');
    expect(await next(told())).toBe('Button : Primary, Changed, Unreviewed, 2 of 2');
  });

  it('says how many snapshots a search has found', async () => {
    renderApp('/builds/build-12?filter=all');
    const search = await screen.findByRole('searchbox', { name: 'Find stories' });
    fireEvent.change(search, { target: { value: 'button' } });
    expect(await next('')).toBe('1 snapshot found');
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(await next(told())).toBe('0 snapshots found');
  });

  it('does the same in the library', async () => {
    renderApp('/projects/project-1/library?story=button--primary');
    await screen.findByRole('heading', { name: 'Button : Primary' });
    press('j');
    expect(await next('')).toBe('Button : Secondary, 2 of 4');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Find stories' }), {
      target: { value: 'card' },
    });
    expect(await next(told())).toBe('1 story found');
  });
});
