import type { GetLibraryResponse } from '@targus/core/browser';
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { capturedLibrary, prBuild, project } from '../../test/fixtures.ts';
import { apiState } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

// A story as a branch or a build captured it, whatever anybody decided about it.

const library = `/projects/${project.id}/library`;
const { branch } = prBuild;
const ofBranch = String(new URLSearchParams({ branch }));

beforeEach(() => {
  apiState.libraryByQuery = { [ofBranch]: capturedLibrary() };
});

describe('a story of a branch', () => {
  it('that is not there is said to be missing from that branch', async () => {
    renderApp(`${library}?story=legacy--old&${ofBranch}`);

    expect(
      await screen.findByText(`This story is not in the library of ${branch}.`),
    ).toBeInTheDocument();
  });

  it('shows its state and leads to where it is reviewed', async () => {
    renderApp(`${library}?story=button--primary&${ofBranch}`);

    const open = await screen.findByRole('link', { name: 'Open in build 12' });
    const snapshot = `/builds/${prBuild.id}/snapshots/snap-button--primary?filter=all`;
    expect(open).toHaveAttribute('href', snapshot);
    expect(screen.getByText(/nobody has reviewed that yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to its review' })).toHaveAttribute(
      'href',
      snapshot,
    );
    expect(open.parentElement).toHaveTextContent('ChangedUnreviewed');
  });

  it('says why the picture is an older one, and what the story threw', async () => {
    const broken = {
      storyId: 'button--broken',
      state: 'error',
      error: 'Boom\n    at Button',
    } as const;
    apiState.libraryByQuery = { [ofBranch]: capturedLibrary([broken]) };
    renderApp(`${library}?story=button--broken&${ofBranch}`);

    expect(
      await screen.findByText(
        'This story failed to render in build 12. The picture is the one accepted last.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Boom')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open its snapshot' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Boom'));
    expect(screen.getByLabelText('Render error')).toHaveTextContent('Boom at Button');
  });
});

describe('the captures of a story of a branch', () => {
  it('are compared with the other platforms of the same branch, but not of a single build', async () => {
    const platforms: GetLibraryResponse['platforms'] = ['ios', 'web'];
    const ios = { ...capturedLibrary(), platforms };
    const web = { ...ios, platform: 'web', build: { ...prBuild, platform: 'web' } } as const;
    // The target is of iOS; the web captures have one of their own, which their link names.
    apiState.libraryByQuery = {
      [`target=ipad&${ofBranch}`]: { ...ios, target: 'ipad', targets: ['', 'ipad'] },
      [`platform=web&${ofBranch}`]: { ...web, platforms, build: { ...web.build, target: 'wide' } },
      [`build=${prBuild.id}`]: ios,
    };
    const { unmount } = renderApp(`${library}?story=card--default&target=ipad&${ofBranch}`);
    expect(await screen.findByRole('link', { name: 'Web · Default' })).toHaveAttribute(
      'href',
      `${library}?story=card--default&platform=web&target=wide&${ofBranch}`,
    );
    unmount();

    renderApp(`${library}?story=card--default&build=${prBuild.id}`);
    await screen.findByRole('heading', { name: 'Forms/Card : Default' });
    expect(document.querySelectorAll('.capture')).toHaveLength(1);
    expect(apiState.libraryQueries.at(-1)).toBe(`build=${prBuild.id}`);
  });

  it('has room for its picture before that arrives', async () => {
    renderApp(`${library}?story=card--default&${ofBranch}`);
    await screen.findByRole('heading', { name: 'Forms/Card : Default' });

    const capture = document.querySelector<HTMLElement>('.capture');
    expect(capture?.style.getPropertyValue('--w')).toBe('390');
    expect(capture?.style.getPropertyValue('--h')).toBe('844');
  });
});
