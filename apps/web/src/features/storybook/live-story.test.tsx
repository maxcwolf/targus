import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from '../../api-client/index.ts';
import { project, publishedStorybook } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { liveFrame, say } from '../../test/preview.ts';
import { renderApp } from '../../test/render.tsx';

// The live story as a whole, on its page, with a test in the place of the preview in the iframe.

const library = `/projects/${project.id}/library`;
const page = `${library}?story=button--primary&view=interactive`;

beforeEach(() => {
  apiState.features.publishedStorybook = true;
  apiState.storybook = publishedStorybook;
});
afterEach(() => {
  vi.useRealTimers();
});

/** What the page asks of the preview from here on: the type and the payload of each request. */
function requestsTo(iframe: HTMLIFrameElement): [string, unknown][] {
  const requests: [string, unknown][] = [];
  const preview = iframe.contentWindow;
  if (preview === null) throw new Error('the iframe has no window');
  vi.spyOn(preview, 'postMessage').mockImplementation((data: unknown) => {
    const { event } = JSON.parse(String(data)) as { event: { type: string; args: unknown[] } };
    requests.push([event.type, event.args[0]]);
  });
  return requests;
}

const argTypes = {
  label: { control: { type: 'text' } },
  lines: { control: { type: 'number', min: 1 } },
  busy: { control: { type: 'boolean' } },
  size: { control: { type: 'select' }, options: ['small', 'large'] },
  tone: { control: { type: 'radio' }, options: ['calm', 'loud'] },
  onPress: {},
};
const prepared = (id: string, args: object = { label: 'Go', size: 'small', tone: 'calm' }) => ({
  id,
  argTypes,
  args,
});

const controls = () => within(screen.getByRole('region', { name: 'Controls' }));

describe('the frame of the live story', () => {
  it('runs without an origin, and says nothing of the page it is on', async () => {
    renderApp(page);

    const iframe = await liveFrame();
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
    expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(iframe).toHaveAttribute(
      'src',
      '/api/storybook-files/link-1/iframe.html?id=button--primary&viewMode=story',
    );
    expect(screen.getByText('Starting the Storybook…')).toBeInTheDocument();
    say(iframe, 'currentStoryWasSet', { storyId: 'button--primary' });
    expect(screen.queryByText('Starting the Storybook…')).not.toBeInTheDocument();
  });

  it('listens to nobody but the preview', async () => {
    renderApp(page);
    const iframe = await liveFrame();

    say(iframe, 'storyPrepared', prepared('button--primary'), { source: window });
    say(iframe, 'storyPrepared', prepared('button--primary'), { source: null });
    say(iframe, 'storyPrepared', prepared('button--primary'), { origin: window.location.origin });
    expect(screen.queryByLabelText('label')).not.toBeInTheDocument();
    expect(screen.getByText('Starting the Storybook…')).toBeInTheDocument();

    say(iframe, 'storyPrepared', prepared('button--primary'));
    expect(screen.getByLabelText('label')).toHaveValue('Go');
  });
});

describe('what the preview says', () => {
  it('shows the names and values it is sent as text', async () => {
    renderApp(page);
    const iframe = await liveFrame();
    const name = '<img src=x onerror=alert(1)>';

    say(iframe, 'storyPrepared', {
      id: 'button--primary',
      argTypes: { [name]: {} },
      args: { [name]: name },
    });

    expect(controls().getByText(name)).toBeVisible();
    expect(controls().getByText(JSON.stringify(name))).toBeVisible();
    expect(document.querySelector('.controls img')).toBeNull();
  });

  it('says so when nothing is heard for long, and starts again when asked', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderApp(page);
    const iframe = await liveFrame();
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('The Storybook does not answer');
    expect(screen.queryByText('Starting the Storybook…')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    const next = await liveFrame();
    expect(next).not.toBe(iframe);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    say(next, 'storyPrepared', prepared('button--primary'));
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('going from story to story', () => {
  it('keeps the preview, and asks it for the next story', async () => {
    renderApp(page);
    const iframe = await liveFrame();
    say(iframe, 'storyPrepared', prepared('button--primary'));
    const requests = requestsTo(iframe);

    fireEvent.keyDown(window, { key: 'j' });

    expect(await screen.findByRole('heading', { name: 'Button : Secondary' })).toBeVisible();
    expect(await liveFrame()).toBe(iframe);
    expect(requests).toEqual([
      ['setCurrentStory', { storyId: 'button--secondary', viewMode: 'story' }],
    ]);
    // The args of the story before are not those of this one, even when they arrive late.
    say(iframe, 'storyArgsUpdated', { storyId: 'button--primary', args: { label: 'Late' } });
    expect(screen.queryByLabelText('label')).not.toBeInTheDocument();
    say(iframe, 'storyPrepared', prepared('button--secondary', { label: 'Second' }));
    expect(screen.getByLabelText('label')).toHaveValue('Second');
  });

  it('asks again when the preview only starts after the reader has moved on', async () => {
    renderApp(page);
    const iframe = await liveFrame();
    fireEvent.keyDown(window, { key: 'j' });
    await screen.findByRole('heading', { name: 'Button : Secondary' });
    const requests = requestsTo(iframe);

    say(iframe, 'currentStoryWasSet', { storyId: 'button--primary' });
    expect(requests).toEqual([
      ['setCurrentStory', { storyId: 'button--secondary', viewMode: 'story' }],
    ]);
    say(iframe, 'currentStoryWasSet', { storyId: 'button--secondary' });
    expect(requests).toHaveLength(1);
  });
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

  it('is offered once another page has taken the place of the preview', async () => {
    renderApp(page);
    const iframe = await liveFrame();
    fireEvent.load(iframe);
    say(iframe, 'storyPrepared', prepared('button--primary'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.load(iframe);

    expect(screen.getByRole('alert')).toHaveTextContent('The story opened another page');
    // Whoever is in the frame now is not listened to.
    expect(screen.queryByLabelText('label')).not.toBeInTheDocument();
    say(iframe, 'storyPrepared', prepared('button--primary'));
    expect(screen.queryByLabelText('label')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await liveFrame()).not.toBe(iframe);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is what the next story does when the preview has gone', async () => {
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

describe('a renewed link', () => {
  it('may be to a newer Storybook, which is named once it is the one on screen', async () => {
    const { queryClient } = renderApp(page);
    await liveFrame();
    const note = () => document.querySelector('.live-note')?.textContent;
    const newer = {
      id: 'storybook-2',
      sha: 'f'.repeat(40),
      baseUrl: '/api/storybook-files/link-2/',
    };
    apiState.storybook = { ...publishedStorybook, ...newer };
    await act(() => queryClient.invalidateQueries({ queryKey: queryKeys.projects }));
    await waitFor(() => {
      expect(apiState.storybookQueries).toHaveLength(2);
    });
    expect(note()).toContain('main at 1234567');

    fireEvent.click(screen.getByRole('button', { name: 'Reload story' }));
    expect(note()).toContain('main at fffffff');
  });

  it('is what the next story starts on, and leaves the one on screen alone', async () => {
    const { queryClient } = renderApp(page);
    const iframe = await liveFrame();
    apiState.storybook = { ...publishedStorybook, baseUrl: '/api/storybook-files/link-2/' };
    await act(() => queryClient.invalidateQueries({ queryKey: queryKeys.projects }));
    await waitFor(() => {
      expect(apiState.storybookQueries).toHaveLength(2);
    });
    expect(await liveFrame()).toBe(iframe);

    fireEvent.keyDown(window, { key: 'j' });
    await screen.findByRole('heading', { name: 'Button : Secondary' });

    const next = await liveFrame();
    expect(next).not.toBe(iframe);
    expect(next).toHaveAttribute(
      'src',
      '/api/storybook-files/link-2/iframe.html?id=button--secondary&viewMode=story',
    );
  });
});

async function open(): Promise<{ iframe: HTMLIFrameElement; requests: [string, unknown][] }> {
  renderApp(page);
  const iframe = await liveFrame();
  say(iframe, 'storyPrepared', prepared('button--primary'));
  return { iframe, requests: requestsTo(iframe) };
}

describe('the controls', () => {
  const update = (updatedArgs: object) => [
    'updateStoryArgs',
    { storyId: 'button--primary', updatedArgs },
  ];

  it('sends what is changed in each kind of control', async () => {
    const { requests } = await open();

    fireEvent.change(screen.getByLabelText('label'), { target: { value: 'Stop' } });
    fireEvent.change(screen.getByLabelText('lines'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('lines'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('switch', { name: 'busy' }));
    fireEvent.change(screen.getByLabelText('size'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('radio', { name: 'loud' }));

    expect(requests).toEqual([
      update({ label: 'Stop' }),
      update({ lines: 3 }),
      update({ lines: '_undefined_' }),
      update({ busy: true }),
      update({ size: 'large' }),
      update({ tone: 'loud' }),
    ]);
  });

  it('shows the args the preview has, also when the story changes them itself', async () => {
    const { iframe } = await open();

    say(iframe, 'storyArgsUpdated', {
      storyId: 'button--primary',
      args: { label: 'Mine', busy: true, size: 'other', tone: 'loud' },
    });

    expect(screen.getByLabelText('label')).toHaveValue('Mine');
    expect(screen.getByRole('switch', { name: 'busy' })).toBeChecked();
    expect(screen.getByLabelText('size')).toHaveDisplayValue('Choose…');
    expect(screen.getByRole('radio', { name: 'loud' })).toBeChecked();
  });

  it('does not take back a letter typed while the one before it is on its way', async () => {
    const { iframe } = await open();
    const label = screen.getByLabelText('label');

    fireEvent.change(label, { target: { value: 'Gob' } });
    fireEvent.change(label, { target: { value: 'Gobi' } });
    say(iframe, 'storyArgsUpdated', { storyId: 'button--primary', args: { label: 'Gob' } });
    expect(label).toHaveValue('Gobi');

    say(iframe, 'storyArgsUpdated', { storyId: 'button--primary', args: { label: 'Gobi' } });
    fireEvent.blur(label);
    expect(label).toHaveValue('Gobi');
  });
});

describe('the panel of the controls', () => {
  it('resets them, and can be put away', async () => {
    const { requests } = await open();

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(requests).toEqual([['resetStoryArgs', { storyId: 'button--primary' }]]);

    fireEvent.click(screen.getByRole('button', { name: 'Controls', expanded: true }));
    expect(screen.queryByRole('region', { name: 'Controls' })).not.toBeInTheDocument();
  });

  it.each([
    ['no args', {}, {}, 'This story has no controls.'],
    [
      'args that cannot be changed',
      { icon: { control: false } },
      { icon: 'star' },
      'None of its values can be changed here.',
    ],
  ])('says when a story has none: %s', async (_, argTypes, args, text) => {
    renderApp(page);
    say(await liveFrame(), 'storyPrepared', { id: 'button--primary', argTypes, args });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  });
});
