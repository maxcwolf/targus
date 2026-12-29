import type { BuildStories, Prop, StoryDetails } from '@targus/core/browser';
import { fireEvent, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { mainBuild, prBuild, project } from '../../test/fixtures.ts';
import { apiError, apiState, server } from '../../test/msw.ts';
import { renderApp } from '../../test/render.tsx';

const prop = (name: string, overrides: Partial<Prop> = {}): Prop => ({
  ...{ name, type: null, required: false, description: null, defaultValue: null, control: null },
  ...overrides,
});

const primary: StoryDetails = {
  title: 'Button',
  sourcePath: 'src/ui/[id]/Button.stories.tsx',
  description: 'As on the home screen.',
  args: [
    { name: 'size', value: '"large"' },
    { name: 'testID', value: '"save"' },
  ],
  play: 'passed',
};

const button = {
  description: 'The main action.\nUse one per `Screen`.\n\nNever two.',
  props: [
    prop('label', { type: 'string', required: true, description: 'What it says.' }),
    prop('size', { type: 'string', options: ['"small"', '"large"'], defaultValue: '"small"' }),
    prop('busy', { type: 'boolean', defaultValue: 'false' }),
  ],
};

/** Every build answers with these details; returns the ids of the builds asked for. */
function serve(story: Partial<StoryDetails> = {}, component: object = {}): string[] {
  const asked: string[] = [];
  const stories: BuildStories = {
    version: 1,
    components: { Button: { ...button, ...component } },
    stories: { 'button--primary': { ...primary, ...story } },
  };
  server.use(
    http.get('*/api/builds/:buildId/stories', ({ params }) => {
      asked.push(String(params.buildId));
      return HttpResponse.json(stories);
    }),
  );
  return asked;
}

const about = (): Promise<HTMLElement> => screen.findByRole('region', { name: 'About the story' });
const rowTexts = (region: HTMLElement): (string | null)[][] =>
  within(region)
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.children].map((cell) => cell.textContent));

const libraryPage = `/projects/${project.id}/library?story=button--primary`;
const snapshotPage = `/builds/${prBuild.id}/snapshots/snap-changed`;

describe('StoryDocs in the library', () => {
  it('lists what the story sets first, then the other props with their defaults', async () => {
    serve();
    renderApp(libraryPage);

    expect(rowTexts(await about())).toEqual([
      ['size', '"large"', '"small" | "large"Default "small"'],
      ['testID', '"save"', ''],
      ['label required', '–', 'What it says.string'],
      ['busy', 'false by default', 'boolean'],
    ]);
  });

  it('says what the component and the story are, and how the play function went', async () => {
    const asked = serve();
    renderApp(libraryPage);

    const region = await about();
    const paragraphs = [...region.querySelectorAll('.story-about p')].map((p) => p.textContent);
    expect(paragraphs.slice(0, 4)).toEqual([
      'The main action.\nUse one per Screen.',
      'Never two.',
      'As on the home screen.',
      'Play function passed',
    ]);
    expect(within(region).getByText('Screen').tagName).toBe('CODE');
    expect(within(region).getByRole('link')).toHaveAttribute(
      'href',
      `https://github.com/acme/mobile/blob/${apiState.library.build?.sha ?? ''}/src/ui/%5Bid%5D/Button.stories.tsx`,
    );
    expect(asked).toEqual([apiState.library.build?.id]);
  });
});

describe('StoryDocs with little to show', () => {
  it('shows only what there is', async () => {
    serve({ description: null, sourcePath: null, play: 'none' }, { description: null });
    renderApp(libraryPage);
    expect(within(await about()).queryByText('About', { selector: 'p' })).not.toBeInTheDocument();
  });

  it('has no values for a story that sets none, only what the props are', async () => {
    serve({ args: [] });
    renderApp(libraryPage);
    const region = await about();
    const headings = within(region).getAllByRole('columnheader');
    expect(headings.map((heading) => heading.textContent)).toEqual(['Prop', 'About']);
    expect(rowTexts(region)).toEqual([
      ['label required', 'What it says.string'],
      ['size', '"small" | "large"Default "small"'],
      ['busy', 'booleanDefault false'],
    ]);
  });
});

describe('StoryDocs and the props of a component', () => {
  it('does not show a type that says nothing', async () => {
    const props = [
      prop('color', { type: 'unknown', options: ['"alert"', '"primary"'] }),
      prop('icon', { type: 'any' }),
      prop('kind', { type: 'other' }),
      prop('name', { type: 'string' }),
    ];
    serve({ args: [] }, { props });
    renderApp(libraryPage);
    expect(rowTexts(await about())).toEqual([
      ['color', '"alert" | "primary"'],
      ['icon', ''],
      ['kind', ''],
      ['name', 'string'],
    ]);
  });

  it('shows no table for a story without props', async () => {
    serve({ args: [], play: 'failed' }, { props: [] });
    renderApp(libraryPage);
    expect(await about()).toHaveTextContent('Play function failed');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('hides the props of a large component that the story does not set', async () => {
    const props = Array.from({ length: 20 }, (_, index) => prop(`p${String(index)}`));
    serve({}, { props });
    renderApp(libraryPage);
    const region = await about();
    expect(rowTexts(region)).toHaveLength(8);

    fireEvent.click(within(region).getByRole('button', { name: 'Show all 22 props' }));

    expect(rowTexts(region)).toHaveLength(22);
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('StoryDocs on a snapshot', () => {
  it('shows what the build of the snapshot knows, and asks for it once', async () => {
    const asked = serve();
    renderApp(snapshotPage);

    expect(rowTexts(await about())[0]?.slice(0, 2)).toEqual(['size', '"large"']);

    fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
    await screen.findByRole('button', { name: /^Undo/ });
    expect(asked).toEqual([prBuild.id]);
  });

  it('shows of a removed story what its baseline knew, with a link to where the file was', async () => {
    const asked = serve();
    apiState.snapshots = apiState.snapshots.map((snapshot) =>
      snapshot.id === 'snap-removed' ? { ...snapshot, storyId: 'button--primary' } : snapshot,
    );
    renderApp(`/builds/${prBuild.id}/snapshots/snap-removed?filter=removed`);

    const link = within(await about()).getByRole('link');
    expect(link.getAttribute('href')).toContain(`/blob/${mainBuild.sha}/src/ui/`);
    expect(asked).toEqual([mainBuild.id]);
  });

  it('is not there for a build that knows nothing of its stories', async () => {
    renderApp(snapshotPage);
    await screen.findByRole('link', { name: 'Build 12 on feature/buttons' });
    expect(screen.queryByRole('region', { name: 'About the story' })).not.toBeInTheDocument();
  });

  it('says so when it cannot be loaded', async () => {
    const fails = http.get('*/api/builds/:buildId/stories', () =>
      apiError(500, 'internal', 'boom'),
    );
    server.use(fails);
    renderApp(snapshotPage);
    expect(
      await screen.findByText('Could not load the props of this story.', undefined, {
        timeout: 4000,
      }),
    ).toBeVisible();

    serve();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await about()).toBeVisible();
  });
});
