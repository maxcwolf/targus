import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { hash, initialLibrary, libraryStory, project } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

const library = `/projects/${project.id}/library`;
const cardPage = `${library}?story=card--default`;

/** The Card story also in dark and at the largest text; the Button stories stay as they are. */
function captureCardVariants(): void {
  const { stories, ...rest } = initialLibrary();
  const card = { storyId: 'card--default', title: 'Forms/Card', name: 'Default' };
  apiState.library = {
    ...rest,
    stories: [
      ...stories,
      libraryStory({ ...card, variant: 'dark', imageHash: hash('5') }),
      libraryStory({ ...card, variant: 'ax5', imageHash: hash('6') }),
    ],
  };
}

const captureLabels = (): (string | null)[] =>
  [...document.querySelectorAll('.capture-label')].map((label) => label.textContent);

/** Loads the picture as a browser would, at its own size in pixels. */
function loadAt(name: string, naturalWidth: number, naturalHeight: number): void {
  const image = screen.getByRole('img', { name });
  Object.defineProperties(image, {
    naturalWidth: { value: naturalWidth },
    naturalHeight: { value: naturalHeight },
  });
  fireEvent.load(image);
}

describe('StoryPage captures', () => {
  it('says so in place of the picture of a story that never rendered', async () => {
    const { stories, ...rest } = initialLibrary();
    const broken = { storyId: 'button--broken', title: 'Button', name: 'Broken' };
    const story = libraryStory({ ...broken, state: 'error', error: 'Boom', imageHash: null });
    apiState.library = { ...rest, stories: [...stories, story] };
    renderApp(`${library}?story=button--broken`);

    expect(await screen.findByText('Did not render')).toBeVisible();
  });

  it('shows every variant of the story side by side, each under its name', async () => {
    captureCardVariants();
    renderApp(cardPage);

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'Forms/Card : Default',
    );
    expect(captureLabels()).toEqual(['Default', 'Dark', 'Text size AX5']);
    expect(screen.getByRole('img', { name: 'Forms/Card : Default (Dark)' })).toHaveAttribute(
      'src',
      `/api/images/${hash('5')}`,
    );
  });

  it('draws them at one scale: the points of the device, whatever the pixels', async () => {
    captureCardVariants();
    renderApp(cardPage);
    await screen.findByRole('heading', { level: 1 });

    loadAt('Forms/Card : Default', 1179, 2556);
    loadAt('Forms/Card : Default (Dark)', 2460, 3540);

    const [phone, tablet] = document.querySelectorAll<HTMLElement>('.capture');
    expect(phone?.style.getPropertyValue('--w')).toBe('393');
    expect(tablet?.style.getPropertyValue('--w')).toBe('820');
    const strip = document.querySelector<HTMLElement>('.captures');
    expect(strip?.style.getPropertyValue('--max-w')).toBe('820');
    expect(strip?.style.getPropertyValue('--max-h')).toBe('1180');
    // Only the phone has round corners.
    expect(phone?.querySelector('.device')).toHaveClass('tall');
    expect(tablet?.querySelector('.device')).not.toHaveClass('tall');
  });

  it('picks a variant, whose history is shown, and keeps it in the address', async () => {
    captureCardVariants();
    const { router } = renderApp(cardPage);
    const variants = await screen.findByLabelText('Variant');

    fireEvent.click(within(variants).getByText('Dark'));

    expect(await screen.findByText(/history is of/)).toHaveTextContent('Dark');
    expect(router.state.location.search).toEqual({ story: 'card--default~dark' });
    expect(document.querySelector('.capture.current')).toHaveTextContent('Dark');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Forms/Card : Default');
  });
});

describe('a picture that does not load', () => {
  it('is offered again', async () => {
    renderApp(cardPage);
    const picture = (): HTMLElement => screen.getByRole('img', { name: 'Forms/Card : Default' });
    await screen.findByRole('heading', { level: 1 });
    // The first failure is tried again at once, without a word.
    fireEvent.error(picture());
    fireEvent.error(picture());

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.load(picture());
    expect(picture()).toHaveClass('is-loaded');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

/** The default of the Card story fits its screen, and that with large text is four of them tall. */
function captureTallCard(): void {
  captureCardVariants();
  apiState.library = {
    ...apiState.library,
    stories: apiState.library.stories.map((story) =>
      story.variant === 'ax5' ? { ...story, height: 10_596 } : story,
    ),
  };
}

describe('a story that was captured taller than its screen', () => {
  const labels = (): (string | null)[] =>
    [...document.querySelectorAll('.capture-label')].map((label) => label.textContent);

  it('is one screen high beside its variants, scrolls, and says so', async () => {
    captureTallCard();
    renderApp(cardPage);

    const name = 'Forms/Card : Default (Text size AX5), scrollable';
    const tall = await screen.findByRole('group', { name });
    // For the arrow keys and Page Down.
    expect(tall).toHaveAttribute('tabindex', '0');
    expect(tall.closest('.capture')).toHaveClass('folded');
    expect(labels()).toEqual(['Default', 'Dark', 'Text size AX5 · scroll for the rest']);
    expect(document.querySelectorAll('.folded')).toHaveLength(1);
  });

  it('is whole at its actual size', async () => {
    captureTallCard();
    renderApp(cardPage);
    fireEvent.click(await screen.findByRole('button', { name: '100%' }));

    expect(document.querySelector('.folded')).not.toBeInTheDocument();
    expect(labels()).toEqual(['Default', 'Dark', 'Text size AX5']);
    expect(screen.queryByRole('group', { name: /scrollable/ })).not.toBeInTheDocument();
  });

  it('is only fitted to the width when it is of a web page', async () => {
    captureTallCard();
    const { build } = apiState.library;
    apiState.library = {
      ...apiState.library,
      platform: 'web',
      build: build && { ...build, platform: 'web' },
    };
    renderApp(cardPage);

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('.folded')).not.toBeInTheDocument();
  });
});

describe('the frame of a story that is taller than its screen', () => {
  it('is that of the device, as around its other variants', async () => {
    captureTallCard();
    const { build, stories } = apiState.library;
    apiState.library = {
      ...apiState.library,
      build: build && { ...build, pixelRatio: 2 },
      // An iPhone SE, on which the story is as tall as a larger phone.
      stories: stories.map((story) => ({
        ...story,
        width: 750,
        height: story.variant === 'ax5' ? 1650 : 1334,
      })),
    };
    renderApp(cardPage);

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelectorAll('.captures .device')).toHaveLength(3);
    expect(document.querySelector('.device.tall')).not.toBeInTheDocument();
  });
});

describe('a story of a build that could not measure the app', () => {
  it('says that its end may be cut off', async () => {
    const { build } = apiState.library;
    apiState.library = {
      ...apiState.library,
      build: build && { ...build, notMeasured: 'update @targus/react-native' },
    };
    renderApp(cardPage);

    expect(await screen.findByText(/its end is cut off/)).toBeVisible();
  });
});

describe('StoryPage tools', () => {
  it('offers no variants to pick from when there is one', async () => {
    renderApp(cardPage);

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByLabelText('Variant')).not.toBeInTheDocument();
    expect(screen.queryByText(/history is of/)).not.toBeInTheDocument();
  });

  it('switches between fitting the window and the actual size, and takes the frame off', async () => {
    renderApp(cardPage);
    await screen.findByRole('heading', { level: 1 });
    const strip = document.querySelector('.captures');
    expect(strip).toHaveClass('fit');
    expect(document.querySelector('.device')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '100%' }));
    fireEvent.click(screen.getByRole('button', { name: 'Frame', pressed: true }));
    expect(strip).toHaveClass('actual');
    expect(document.querySelector('.device')).not.toBeInTheDocument();

    // Both stay as they were on the next story.
    fireEvent.keyDown(window, { key: 'k' });
    expect(await screen.findByRole('heading', { name: 'Button : Secondary' })).toBeVisible();
    expect(document.querySelector('.captures')).toHaveClass('actual');
    expect(document.querySelector('.device')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
    expect(document.querySelector('.captures')).toHaveClass('fit');
  });
});

describe('StoryPage navigation', () => {
  it('opens a story on its own and steps through the library', async () => {
    renderApp(library);

    fireEvent.click(await screen.findByRole('link', { name: 'Button : Secondary' }));

    expect(await screen.findByRole('heading', { name: 'Button : Secondary' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Button : Secondary' })).toHaveAttribute(
      'src',
      `/api/images/${hash('2')}`,
    );
    const steps = screen.getByRole('navigation', { name: 'Stories' });
    expect(steps).toHaveTextContent('2 of 4');
    expect(within(steps).getByRole('link', { name: 'Previous' })).toHaveAttribute(
      'href',
      `${library}?story=button--primary`,
    );

    fireEvent.click(within(steps).getByRole('link', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Forms/Card : Default' })).toBeVisible();
  });

  it('steps by story, not by variant, stops at the ends and leaves with Escape', async () => {
    captureCardVariants();
    const { router } = renderApp(`${cardPage}~dark`);
    await screen.findByRole('heading', { name: 'Forms/Card : Default' });

    fireEvent.keyDown(window, { key: 'j' });
    expect(await screen.findByRole('heading', { name: 'legacy : legacy--old' })).toBeVisible();
    expect(router.state.location.search).toEqual({ story: 'legacy--old' });
    expect(screen.queryByRole('link', { name: 'Next' })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'j' });
    fireEvent.keyDown(window, { key: 'k' });
    expect(await screen.findByRole('heading', { name: 'Forms/Card : Default' })).toBeVisible();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByRole('link', { name: 'Button : Primary' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({});
  });
});

describe('StoryPage stepping order', () => {
  it('steps in the order of the sidebar, which keeps a component together', async () => {
    const { stories, ...rest } = initialLibrary();
    const late = libraryStory({ storyId: 'button--late', title: 'Button', name: 'Late' });
    apiState.library = { ...rest, stories: [...stories, late] };
    renderApp(`${library}?story=button--secondary`);
    await screen.findByRole('heading', { name: 'Button : Secondary' });

    fireEvent.keyDown(window, { key: 'j' });

    expect(await screen.findByRole('heading', { name: 'Button : Late' })).toBeVisible();
  });

  it('keeps stepping within the search results', async () => {
    renderApp(`${library}?story=button--primary`);
    const search = await screen.findByRole('searchbox', { name: 'Find stories' });

    fireEvent.change(search, { target: { value: 'button' } });

    expect(screen.getByRole('navigation', { name: 'Stories' })).toHaveTextContent('1 of 2');
    fireEvent.change(search, { target: { value: 'card' } });
    expect(screen.getByRole('navigation', { name: 'Stories' })).toHaveTextContent('1 of 4');
  });
});
