import { describe, expect, it } from 'vitest';

import type { EventBuild, NotificationEvent } from './event.ts';
import { slackMessage } from './slack-message.ts';

const timestamp = '2026-12-26T10:00:00.000Z';
const project = { id: 'p1', name: 'storefront', repo: 'example-org/storefront' };
const url = 'https://targus.test/builds/b128';
const build: EventBuild = {
  id: 'b128',
  number: 128,
  url,
  branch: 'feat/new-header',
  sha: 'a'.repeat(40),
  prNumber: 41,
  platform: 'ios',
  target: 'dark',
  status: 'pending',
  ciUrl: null,
  hasBaseline: true,
  counts: { changed: 9, new: 2, removed: 1, error: 0 },
  pendingCount: 12,
};
const onMain = { ...build, number: 130, branch: 'main', prNumber: null, target: '' };
const pullRequest = '<https://github.com/example-org/storefront/pull/41|#41>';

const story = (title: string, name: string | null = 'Default') => ({ title, name });

const linesOf = (event: NotificationEvent): string[] => slackMessage(event).text.split('\n');

function needsReview(
  overrides: Partial<Extract<NotificationEvent, { type: 'build.needs_review' }>['data']> = {},
): NotificationEvent {
  const stories = [story('Components/Header'), story('Button'), story('Checkout')];
  const data = { project, build, stories, storyCount: 12, componentCount: 7, ...overrides };
  return { type: 'build.needs_review', timestamp, data };
}

function reviewed(
  overrides: Partial<Extract<NotificationEvent, { type: 'build.reviewed' }>['data']>,
): NotificationEvent {
  const stories = [story('Header', 'Long title')];
  const data = { project, build, stories, storyCount: 1, by: 'anna', reason: null };
  return {
    type: 'build.reviewed',
    timestamp,
    data: { ...data, outcome: 'denied', ...overrides },
  };
}

function comment(body: string): NotificationEvent {
  const written = { url: `${url}/snapshots/s1`, author: 'anna', body };
  const stories = [story('Header', 'Long title')];
  return {
    type: 'comment.added',
    timestamp,
    data: { project, build: onMain, stories, storyCount: 1, comment: written },
  };
}

describe('the Slack message about results', () => {
  it('says how many changes need review, where, and in which components', () => {
    expect(slackMessage(needsReview())).toEqual({
      text: [
        `*<${url}|12 changes need review>* in storefront · iOS dark`,
        `feat/new-header · ${pullRequest} · build 128 · 9 changed, 2 new, 1 removed`,
        'Header, Button, Checkout and 4 more components',
      ].join('\n'),
      unfurl_links: false,
    });
  });

  it('counts one change, and one more component, as one', () => {
    const [headline] = linesOf(needsReview({ storyCount: 1, componentCount: 3 }));
    const [, , components] = linesOf(needsReview({ componentCount: 4 }));

    expect(headline).toContain('|1 change needs review>');
    expect(components).toBe('Header, Button, Checkout and 1 more component');
  });

  it('says that everything is new when there was nothing to compare with', () => {
    const first = { ...build, hasBaseline: false };

    expect(linesOf(needsReview({ build: first }))[0]).toBe(
      `*<${url}|No baseline yet: 12 new snapshots need review>* in storefront · iOS dark`,
    );
    expect(linesOf(needsReview({ build: first, storyCount: 1 }))[0]).toContain(
      '|No baseline yet: 1 new snapshot needs review>',
    );
  });
});

describe('the Slack message about a run that failed', () => {
  it('names the stories that failed to render and links the CI run', () => {
    const stories = [story('Header', 'Long title'), story('Cart', 'Empty')];
    const failed = { ...onMain, ciUrl: 'https://ci.example.org/run/1?a=1&b=<2>|3' };
    const data = { project, build: failed, stories, storyCount: 3 };

    expect(
      linesOf({
        type: 'build.failed',
        timestamp,
        data: { ...data, outcome: 'stories_failed' },
      }),
    ).toEqual([
      `*<${url}|3 snapshots failed to render>* in storefront · iOS`,
      'main · build 130 · <https://ci.example.org/run/1?a=1&amp;b=&lt;2&gt;%7C3|CI run>',
      'Header / Long title, Cart / Empty and 1 more',
    ]);
  });

  it('says that a run did not finish', () => {
    const data = { project, build: onMain, stories: [], storyCount: 0 };

    expect(
      linesOf({ type: 'build.failed', timestamp, data: { ...data, outcome: 'unfinished' } }),
    ).toEqual([`*<${url}|The run did not finish>* in storefront · iOS`, 'main · build 130']);
  });

  it('names a story without a name by its component', () => {
    const stories = [story('header--long', null)];

    expect(linesOf(reviewed({ stories }))[2]).toBe('header--long');
  });
});

describe('the Slack message about what people do', () => {
  it('says who approved, of the commit and not of one platform', () => {
    expect(linesOf(reviewed({ outcome: 'approved', stories: [], storyCount: 0 }))).toEqual([
      `*<${url}|Changes approved by anna>* in storefront`,
      `feat/new-header · ${pullRequest} · build 128`,
    ]);
  });

  it('says who denied what, and why', () => {
    const one = linesOf(reviewed({ reason: 'The icon overlaps the text' }));
    const many = linesOf(reviewed({ storyCount: 3 }));

    expect(one[0]).toBe(`*<${url}|anna denied a change>* in storefront · iOS dark`);
    expect(one[2]).toBe('Header / Long title: "The icon overlaps the text"');
    expect(many[0]).toContain('|anna denied 3 changes>');
    expect(many[2]).toBe('Header / Long title and 2 more');
  });

  it('quotes the start of a comment, every line of it', () => {
    expect(linesOf(comment('First\nsecond'))).toEqual([
      `*<${url}/snapshots/s1|anna commented on Header / Long title>* in storefront · iOS`,
      '> First',
      '> second',
    ]);
    expect(linesOf(comment('x'.repeat(301)))[1]).toBe(`> ${'x'.repeat(300)}…`);
  });

  it('never cuts a character in two, which would not be text any more', () => {
    const start = 'x'.repeat(299);

    expect(linesOf(comment(`${start}\u{1f600} and more`))[1]).toBe(`> ${start}\u{1f600}…`);
  });

  it('says what a new channel hears about', () => {
    const events = ['build.needs_review', 'build.failed', 'build.reviewed'] as const;

    expect(
      linesOf({ type: 'webhook.test', timestamp, data: { project, events: [...events] } }),
    ).toEqual([
      '*targus is connected to storefront.* This channel hears about: needs review, failed, approved or denied.',
    ]);
  });
});

describe('what people typed, in a Slack message', () => {
  it('is text, never markup or a line of its own', () => {
    const typed = '<!channel> & <https://evil.example|build>\nx';
    const text = 'x';
    const plain = '&lt;!channel&gt; &amp; &lt;https://evil.example|build&gt; x';

    const lines = linesOf(
      needsReview({
        project: { ...project, name: typed },
        build: { ...build, branch: typed, target: typed },
        stories: [story(`Components/${text}`), story(typed.replaceAll('/', ' '))],
        componentCount: 2,
      }),
    );

    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(`*<${url}|12 changes need review>* in ${plain} · iOS ${plain}`);
    expect(lines[1]).toContain(`${plain} · ${pullRequest}`);
    expect(lines.join('\n')).not.toMatch(/<!|<https:\/\/evil/);
    expect(linesOf(comment(typed))[1]).toBe(
      '> &lt;!channel&gt; &amp; &lt;https://evil.example|build&gt;',
    );
    expect(linesOf(reviewed({ by: typed, reason: typed })).join('\n')).not.toContain('<!');
  });

  it('keeps a long branch on one line', () => {
    const branch = 'b'.repeat(300);

    expect(linesOf(needsReview({ build: { ...build, branch } }))[1]).toContain(`${branch} · `);
  });
});
