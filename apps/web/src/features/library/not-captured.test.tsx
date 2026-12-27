import type { GetLibraryResponse } from '@targus/core/browser';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { initialLibrary, project, publishedStorybook } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { liveFrame } from '../../test/preview.ts';
import { renderApp } from '../../test/render.tsx';

const library = `/projects/${project.id}/library`;

beforeEach(() => {
  apiState.features.publishedStorybook = true;
  apiState.storybook = publishedStorybook;
});

const banner = (): HTMLElement | null => document.querySelector('.story-canvas > .banner');

/** Android has the Card story alone; iOS, as ever, has the Button story too. */
function onAndroid(basis: 'accepted' | 'captured' = 'accepted'): void {
  const { build, stories, ...rest } = initialLibrary();
  if (!build) throw new Error('expected a build');
  const platforms: GetLibraryResponse['platforms'] = ['ios', 'android'];
  apiState.library = { ...rest, build, stories, platforms };
  apiState.libraryByPlatform = {
    android: {
      ...{ ...rest, basis, platforms, platform: 'android', target: 'dark', targets: ['dark'] },
      build: { ...build, id: 'build-20', platform: 'android', target: 'dark' },
      stories: stories.filter(({ title }) => title === 'Forms/Card'),
    },
  };
}

/** The same stories, captured of a web app. */
function webLibrary({ build, ...rest }: GetLibraryResponse): GetLibraryResponse {
  if (!build) throw new Error('expected a build');
  const web = { ...build, id: 'build-21', platform: 'web' } as const;
  return { ...rest, platform: 'web', targets: [''], build: web };
}
const primary = `${library}?story=button--primary`;

describe('a story without a capture on the platform on screen', () => {
  it('says that it is the web preview, and leads to where there is a capture', async () => {
    onAndroid();
    renderApp(`${primary}&platform=android&view=interactive`);

    await liveFrame();
    expect(banner()).toHaveTextContent(
      'No accepted capture on Android (dark). This is the web preview.',
    );
    expect(await screen.findByRole('link', { name: 'See its iOS captures' })).toHaveAttribute(
      'href',
      `${primary}&platform=ios&view=captures`,
    );
    expect(
      screen.getByText(/No accepted capture of this story on Android \(dark\) yet/),
    ).toBeInTheDocument();
  });

  it('leads to the other targets of the same platform first', async () => {
    const { stories, ...rest } = initialLibrary();
    const cards = stories.filter(({ title }) => title === 'Forms/Card');
    const platforms: GetLibraryResponse['platforms'] = ['ios', 'web'];
    const ios = { ...rest, platforms, targets: ['', 'dark', 'ipad'] };
    apiState.library = { ...ios, stories };
    apiState.libraryByQuery = {
      'platform=ios&target=dark': { ...ios, target: 'dark', stories: cards },
      'platform=ios&target=ipad': { ...ios, target: 'ipad', stories: cards },
      'platform=web': { ...webLibrary({ ...rest, stories }), platforms },
    };
    renderApp(`${primary}&platform=ios&target=dark&view=interactive`);

    expect(await screen.findByRole('link', { name: 'See its Web captures' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'See its iOS captures' })).toHaveAttribute(
      'href',
      `${primary}&platform=ios&view=captures`,
    );
    // The iPad has no capture of it either.
    expect(banner()).toHaveTextContent(/See its iOS captures · See its Web captures$/);
  });

  it('does not ask for the other targets when it was captured', async () => {
    apiState.library = { ...initialLibrary(), targets: ['', 'dark'] };
    renderApp(`${primary}&view=interactive`);

    await liveFrame();
    expect(apiState.libraryQueries.join()).not.toContain('target');
  });

  it('says of a build that it did not capture it', async () => {
    onAndroid('captured');
    renderApp(`${primary}&platform=android`);

    await liveFrame();
    expect(banner()).toHaveTextContent('Not captured on Android (dark).');
  });
});

describe('the note about a story without a capture', () => {
  it('is not there where it was captured, nor for a page of docs, which never is', async () => {
    renderApp(`${primary}&view=interactive`);
    await liveFrame();
    expect(banner()).not.toBeInTheDocument();
    cleanup();

    renderApp(`${library}?story=forms-card--docs`);
    await liveFrame();
    expect(banner()).not.toBeInTheDocument();
  });

  it('makes way for the story in full screen', async () => {
    onAndroid();
    renderApp(`${primary}&platform=android&view=interactive`);
    await liveFrame();
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));

    expect(await screen.findByRole('button', { name: 'Leave full screen' })).toBeInTheDocument();
    expect(banner()).not.toBeInTheDocument();
  });
});
