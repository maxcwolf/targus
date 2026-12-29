import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { project, publishedStorybook } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { liveFrame, requestsTo, say } from '../../test/preview.ts';
import { renderApp } from '../../test/render.tsx';

// What the page makes of the loads of the iframe with the live story (ADR 0052).

const page = `/projects/${project.id}/library?story=button--primary&view=interactive`;

beforeEach(() => {
  apiState.features.publishedStorybook = true;
  apiState.storybook = publishedStorybook;
});
afterEach(() => {
  vi.useRealTimers();
});

const prepared = (id: string) => ({
  id,
  argTypes: { label: { control: { type: 'text' } } },
  args: { label: 'Go' },
});

describe('a story that is loaded again', () => {
  it('starts afresh, and with what the server has now', async () => {
    renderApp(page);
    const iframe = await liveFrame();
    say(iframe, 'storyPrepared', prepared('button--primary'));

    fireEvent.click(screen.getByRole('button', { name: 'Reload story' }));

    const next = await liveFrame();
    expect(next).not.toBe(iframe);
    expect(next.src).toBe(iframe.src);
    expect(screen.getByText('Starting the Storybook…')).toBeInTheDocument();
  });
});

describe('another load of the iframe', () => {
  it('offers to start again when another page has taken the place of the preview', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderApp(page);
    const iframe = await liveFrame();
    fireEvent.load(iframe);
    say(iframe, 'storyPrepared', prepared('button--primary'));
    const requests = requestsTo(iframe);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(requests).toEqual([]);

    fireEvent.load(iframe);
    expect(requests).toEqual([
      ['setCurrentStory', { storyId: 'button--primary', viewMode: 'story' }],
    ]);
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByRole('alert')).toHaveTextContent('The story opened another page');
    // Whoever is in the frame now is not listened to.
    expect(screen.queryByLabelText('label')).not.toBeInTheDocument();
    say(iframe, 'storyPrepared', prepared('button--primary'));
    expect(screen.queryByLabelText('label')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await liveFrame()).not.toBe(iframe);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('has the next story start afresh when the preview has gone', async () => {
    renderApp(page);
    const iframe = await liveFrame();
    fireEvent.load(iframe);
    fireEvent.load(iframe);

    fireEvent.keyDown(window, { key: 'j' });

    await screen.findByRole('heading', { name: 'Button : Secondary' });
    const next = await liveFrame();
    expect(next).not.toBe(iframe);
    expect(next.src).toContain('id=button--secondary');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('another load without another page', () => {
  // Safari tells of a load when a story goes to a `#` of its own page.
  it('changes nothing when the preview is still there', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderApp(page);
    const iframe = await liveFrame();
    fireEvent.load(iframe);
    say(iframe, 'storyPrepared', prepared('button--primary'));

    for (let load = 2; load < 4; load += 1) {
      fireEvent.load(iframe);
      expect(screen.getByLabelText('label')).toHaveValue('Go');
      say(iframe, 'currentStoryWasSet', { storyId: 'button--primary' });
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByLabelText('label')).toHaveValue('Go');
    }
  });

  it('waits for a preview that loads twice before it says a word', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderApp(page);
    const iframe = await liveFrame();
    fireEvent.load(iframe);
    fireEvent.load(iframe);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    say(iframe, 'storyPrepared', prepared('button--primary'));
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('label')).toHaveValue('Go');
  });
});
