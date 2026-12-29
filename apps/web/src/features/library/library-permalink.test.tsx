import type { GetLibraryResponse } from '@targus/core/browser';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  hash,
  initialLibrary,
  libraryStory,
  prBuild,
  project,
  publishedStorybook,
} from '../../test/fixtures.ts';
import { apiState, server } from '../../test/msw.ts';
import { liveFrame } from '../../test/preview.ts';
import { renderApp } from '../../test/render.tsx';

// "Copy permalink": whoever opens the link sees what was on the screen it was copied from.

const library = `/projects/${project.id}/library`;
const { branch } = prBuild;
const ofBranch = String(new URLSearchParams({ branch }));
const primary = { storyId: 'button--primary', title: 'Button', name: 'Primary' };

const captures: GetLibraryResponse = {
  ...initialLibrary(),
  basis: 'captured',
  build: prBuild,
  builds: [prBuild],
  stories: [libraryStory({ ...primary, state: 'changed', imageHash: hash('8') })],
};

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  apiState.libraryByQuery = { [ofBranch]: captures, [`build=${prBuild.id}`]: captures };
  writeText.mockReset().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

const button = () => screen.findByRole('button', { name: 'Copy permalink' });

/** Copies the link, and gives its address on this host. */
async function copy(): Promise<string> {
  fireEvent.click(await button());
  await screen.findByText('Copied');
  const link = writeText.mock.lastCall?.[0] ?? '';
  expect(link).toMatch(`${location.origin}${library}?`);
  return link.slice(location.origin.length);
}

const searchOf = (link: string) => Object.fromEntries(new URL(link, location.origin).searchParams);

const pictures = () =>
  [...document.querySelectorAll('.capture img')].map((image) => image.getAttribute('src'));

async function pickBranch(name: string): Promise<void> {
  const select = await screen.findByRole('combobox', { name: 'Branch' });
  await within(select).findByRole('option', { name });
  fireEvent.change(select, { target: { value: name } });
}

describe('the permalink', () => {
  it('is of the build on screen and the story in it, not of the branch', async () => {
    renderApp(`${library}?story=button--primary&${ofBranch}`);

    expect(await copy()).toBe(`${library}?story=button--primary&build=${prBuild.id}`);
  });

  it('shows the picture that is accepted, not the change of it in that build', async () => {
    const story = libraryStory({ ...primary, state: 'changed', review: 'pending' });
    const accepted = { ...captures, basis: 'accepted' as const, stories: [story] };
    apiState.library = accepted;
    apiState.libraryByQuery = {
      [`build=${prBuild.id}`]: captures,
      [`build=${prBuild.id}&basis=accepted`]: accepted,
    };
    const { unmount } = renderApp(`${library}?story=button--primary`);
    const link = await copy();
    const copied = pictures();
    unmount();

    renderApp(link);
    await screen.findByRole('heading', { name: 'Button : Primary' });
    expect(pictures()).toEqual(copied);
    expect(copied).toEqual([`/api/images/${hash('4')}`]);
    const builds = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Build' });
    expect(builds.selectedOptions[0]).toHaveTextContent('Accepted as of build 12');

    // The build itself is still there to pick.
    fireEvent.change(builds, { target: { value: prBuild.id } });
    await waitFor(() => {
      expect(pictures()).toEqual([`/api/images/${hash('8')}`]);
    });
  });
});

describe('the permalink button', () => {
  it('says that it copied only of the link that it did', async () => {
    renderApp(`${library}?${ofBranch}`);
    await copy();

    fireEvent.click(screen.getByRole('link', { name: 'Button : Primary, Changed' }));

    await screen.findByRole('heading', { name: 'Button : Primary' });
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });

  it('waits for the branch that was just picked', async () => {
    renderApp(library);
    await button();
    server.use(
      http.get('*/api/projects/:projectId/library', async () => {
        await delay(100);
      }),
    );

    await pickBranch(branch);

    await waitFor(async () => {
      expect(await button()).toHaveAttribute('aria-disabled', 'true');
    });
    fireEvent.click(await button());
    expect(writeText).not.toHaveBeenCalled();
    await screen.findByRole('link', { name: 'Build 12' });
    expect(searchOf(await copy())).toEqual({ build: prBuild.id });
  });
});

describe('the permalink of the published Storybook', () => {
  beforeEach(() => {
    apiState.features.publishedStorybook = true;
    apiState.storybook = publishedStorybook;
  });

  it('names it too when it is of another commit than the build', async () => {
    renderApp(`${library}?story=button--primary&${ofBranch}&view=interactive`);
    await liveFrame();

    expect(searchOf(await copy())).toEqual({
      story: 'button--primary',
      branch: publishedStorybook.branch,
      sha: publishedStorybook.sha,
      build: prBuild.id,
      view: 'interactive',
    });
  });

  // What `targus publish` prints: it names no story, and the page opens on the first.
  const publishLink = `${library}?view=interactive&branch=main&sha=${publishedStorybook.sha}`;

  it('opens the running story, from the link that publishing one prints', async () => {
    renderApp(publishLink);
    await liveFrame();

    expect(searchOf(await copy())).toMatchObject({
      story: 'button--primary',
      view: 'interactive',
    });
  });

  it('is not needed to stay in the live view when another branch is picked', async () => {
    const { router } = renderApp(publishLink);
    await liveFrame();

    await pickBranch(branch);

    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        story: 'button--primary',
        branch,
        view: 'interactive',
      });
    });
  });
});
