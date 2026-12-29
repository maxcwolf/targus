import { describe, expect, it } from 'vitest';

import { emptyTally, tallySnapshots } from '../build-status.ts';
import { Build, type BuildStatus } from '../contracts/build.ts';
import { Snapshot } from '../contracts/snapshot.ts';
import {
  buildNews,
  commentNews,
  isKnownFrom,
  type BuildChange,
  type NewsBuild,
} from './build-news.ts';
import { NotificationEvent } from './event.ts';

const build = Build.parse({
  id: 'b128',
  projectId: 'p1',
  number: 128,
  sha: 'a'.repeat(40),
  branch: 'feat/new-header',
  prNumber: 41,
  mergeBaseSha: null,
  baselineBuildId: 'b100',
  trigger: 'pr',
  device: 'iPhone 17',
  appearance: 'dark',
  platform: 'ios',
  target: 'dark',
  pixelRatio: 3,
  status: 'pending',
  createdAt: '2026-01-01T00:00:00.000Z',
  completedAt: null,
  checkRunId: null,
});

function snapshot(storyId: string, fields: Partial<Snapshot> = {}): Snapshot {
  return Snapshot.parse({
    id: `s-${storyId}`,
    buildId: build.id,
    storyId,
    variant: 'default',
    title: `Components/${storyId}`,
    name: 'Default',
    imageHash: '1'.repeat(64),
    width: 1,
    height: 1,
    baselineHash: null,
    diffHash: null,
    diffRatio: null,
    state: 'changed',
    review: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    ...fields,
  });
}

const pending = (storyId: string) => snapshot(storyId);
const approved = (storyId: string) => snapshot(storyId, { review: 'approved' });
const denied = (storyId: string) => snapshot(storyId, { review: 'denied' });
const broken = (storyId: string) => snapshot(storyId, { state: 'error', imageHash: null });
const unchanged = (storyId: string) => snapshot(storyId, { state: 'unchanged' });
const quarantined = (storyId: string) => snapshot(storyId, { variant: 'quarantined' });

const project = { id: 'p1', name: 'storefront', repo: 'example-org/storefront', orgId: 'secret' };

function newsOf(
  snapshots: readonly Snapshot[],
  change: BuildChange,
  overrides: Partial<Build> = {},
) {
  const of: NewsBuild = {
    project,
    build: { ...build, ...overrides },
    url: 'https://targus.test/builds/b128',
    snapshots,
    isQuarantined: ({ variant }) => variant === 'quarantined',
    at: new Date('2026-12-26T10:00:00.000Z'),
  };
  return buildNews(of, change);
}

const results: BuildChange = { kind: 'results' };
const review = (deniedNow: readonly Snapshot[] = [], before: BuildStatus = 'pending') =>
  ({ kind: 'review', by: 'anna', reason: null, before, denied: deniedNow }) as const;

describe('buildNews', () => {
  it.each([
    ['results to review', [pending('a')], results, 'needs_review', false],
    ['results that failed', [broken('a'), pending('b')], results, 'failed', false],
    ['the last approval', [approved('a')], review(), 'approved', false],
    ['the first denial', [denied('a'), pending('b')], review([denied('a')]), 'denied', false],
    ['an approval or an undo that leaves some', [pending('a')], review(), 'needs_review', true],
    ['a run that died', [], { kind: 'gave_up' }, 'failed', false],
  ] as const)('tells %s', (_what, snapshots, change, state, settles) => {
    const news = newsOf(snapshots, change);

    expect(news).toMatchObject({ state, settles });
    expect(NotificationEvent.parse(news?.event)).toEqual(news?.event);
  });

  it.each([
    ['nothing changed', [unchanged('a')]],
    ['everything was approved before', [approved('a')]],
    ['only quarantined stories changed', [quarantined('a')]],
  ])('remembers results without a message when %s', (_what, snapshots) => {
    expect(newsOf(snapshots, results)).toEqual({
      settles: false,
      state: 'passed',
      about: [],
      storyIds: [],
      event: null,
    });
  });

  it.each([
    ['the same results again after a denial', [denied('a')], results],
    ['another denial', [denied('a'), denied('b')], review([denied('b')], 'denied')],
    [
      'a decision on a quarantined story',
      [approved('a'), quarantined('b')],
      review([], 'accepted'),
    ],
    ['a review of a build with failures', [broken('a'), approved('b')], review([], 'failed')],
  ] as const)('has nothing to say of %s', (_what, snapshots, change) => {
    expect(newsOf(snapshots, change)).toBeNull();
  });
});

describe('buildNews after a quarantine', () => {
  const recount = { kind: 'recount' } as const;

  it('says nothing new, and remembers what is left', () => {
    expect(newsOf([pending('a'), quarantined('b')], recount)).toMatchObject({
      state: 'needs_review',
      settles: true,
    });
    for (const left of [approved('a'), unchanged('a')]) {
      const news = newsOf([left, quarantined('b')], recount);
      expect(news).toMatchObject({ state: 'passed', settles: false, event: null });
    }
    expect(newsOf([broken('a'), quarantined('b')], recount)).toBeNull();
    expect(newsOf([denied('a'), quarantined('b')], recount)).toBeNull();
  });
});

describe('buildNews of special runs', () => {
  it('is silent about a run of the stories somebody asked for', () => {
    const left = snapshot('z', { state: 'skipped', skipReason: 'filter' });

    expect(newsOf([pending('a'), left], results)).toBeNull();
    expect(newsOf([approved('a'), left], review())).toBeNull();
  });

  it('tells a build that left unaffected stories out like any other', () => {
    const left = snapshot('z', { state: 'skipped', skipReason: 'unaffected' });

    expect(newsOf([pending('a'), left], results)?.state).toBe('needs_review');
  });

  it('counts confirmed removals as an approval', () => {
    const removed = snapshot('a', { state: 'removed', review: 'approved', reviewedBy: 'anna' });

    expect(newsOf([removed], review())?.state).toBe('approved');
  });
});

describe('what a state is about', () => {
  const aboutOf = (snapshots: readonly Snapshot[]) => newsOf(snapshots, results)?.about;

  it('is the same for the same pending changes, whatever their order and the rest', () => {
    const first = aboutOf([pending('a'), pending('b'), unchanged('c')]);

    expect(aboutOf([approved('d'), pending('b'), pending('a')])).toEqual(first);
    expect(aboutOf([pending('a')])).not.toEqual(first);
  });

  it('is another one when a story looks different again', () => {
    const again = snapshot('a', { imageHash: '2'.repeat(64) });

    expect(aboutOf([again])).not.toEqual(aboutOf([pending('a')]));
  });

  it('is what is left after a partial approval', () => {
    const left = newsOf([approved('a'), pending('b')], review());

    expect(left?.about).toEqual(aboutOf([pending('b')]));
  });

  it('is the stories that failed, or that the run did not finish', () => {
    expect(aboutOf([broken('a')])).not.toEqual(aboutOf([broken('b')]));
    expect(newsOf([], { kind: 'gave_up' })?.about).toEqual(['unfinished']);
  });
});

describe('the event of results', () => {
  it('names one story of each of the first components and counts the rest', () => {
    const stories = ['a', 'b', 'c', 'd'].flatMap((title) => [
      snapshot(`${title}-1`, { title }),
      snapshot(`${title}-2`, { title }),
    ]);
    const all = [...stories, quarantined('q')];

    const event = newsOf(all, results)?.event;

    expect(event).toMatchObject({
      type: 'build.needs_review',
      timestamp: '2026-12-26T10:00:00.000Z',
      data: { storyCount: 8, componentCount: 4 },
    });
    expect(event?.data).toMatchObject({
      stories: ['a', 'b', 'c'].map((title) => ({ title, name: 'Default' })),
    });
  });

  it('counts what the build counts as pending', () => {
    const removed = snapshot('gone', { state: 'removed' });
    const all = [pending('a'), removed, quarantined('q'), approved('b'), broken('c')];
    const tally = tallySnapshots(all, ({ variant }) => variant === 'quarantined');

    const event = newsOf(
      all.filter(({ state }) => state !== 'error'),
      results,
    )?.event;

    expect(event?.data).toMatchObject({
      storyCount: tally.pendingCount,
      build: { status: 'pending', pendingCount: tally.pendingCount },
    });
  });

  it('says whether there was anything to compare with', () => {
    const { event } = newsOf([pending('a')], results, { baselineBuildId: null }) ?? {};

    expect(event?.data).toMatchObject({ build: { hasBaseline: false } });
  });

  it('names a story nobody has the title of by its id', () => {
    const unnamed = snapshot('header--long', { title: null, name: null });

    expect(newsOf([unnamed], results)?.event?.data).toMatchObject({
      stories: [{ title: 'header--long', name: null }],
    });
  });
});

describe('the event of what a reviewer does', () => {
  it('says who denied what and why, and nothing of the project but its names', () => {
    const change = { ...review([denied('a')]), reason: 'The icon overlaps the text' } as const;

    expect(newsOf([denied('a')], change)?.event).toEqual({
      type: 'build.reviewed',
      timestamp: '2026-12-26T10:00:00.000Z',
      data: {
        project: { id: 'p1', name: 'storefront', repo: 'example-org/storefront' },
        build: {
          id: 'b128',
          number: 128,
          url: 'https://targus.test/builds/b128',
          branch: 'feat/new-header',
          sha: 'a'.repeat(40),
          prNumber: 41,
          platform: 'ios',
          target: 'dark',
          status: 'denied',
          ciUrl: null,
          hasBaseline: true,
          counts: { changed: 1, new: 0, removed: 0, error: 0 },
          pendingCount: 0,
        },
        outcome: 'denied',
        by: 'anna',
        reason: 'The icon overlaps the text',
        stories: [{ title: 'Components/a', name: 'Default' }],
        storyCount: 1,
      },
    });
  });

  it('tells of a comment with the build it is on', () => {
    const comment = { url: 'https://targus.test/builds/b128/s-a', author: 'anna', body: 'Hm' };
    const at = new Date('2026-12-26T10:00:00.000Z');

    const event = commentNews(
      { project, build, url: 'https://targus.test/builds/b128', at },
      emptyTally,
      pending('a'),
      comment,
    );

    expect(NotificationEvent.parse(event)).toEqual(event);
    expect(event).toMatchObject({
      type: 'comment.added',
      data: { comment, storyCount: 1, build: { number: 128, status: 'pending' } },
    });
  });
});

describe('a denial taken back while others stay', () => {
  it('names who denied the others, and not the story nobody denies any more', () => {
    const others = [
      snapshot('a'),
      snapshot('b', { review: 'denied', reviewedBy: 'bert' }),
      approved('c'),
    ];

    const news = newsOf(others, review([], 'denied'));

    expect(news).toMatchObject({ state: 'denied', settles: false });
    expect(news?.event?.data).toMatchObject({
      by: 'bert',
      reason: null,
      stories: [{ title: 'Components/b' }],
      storyCount: 1,
    });
  });
});

describe('isKnownFrom', () => {
  const told = (...snapshots: Snapshot[]) => {
    const news = newsOf(snapshots, results);
    if (news === null) throw new Error('no news');
    return news;
  };
  const other = (storyId: string) => snapshot(storyId, { imageHash: '2'.repeat(64) });

  it('knows the same stories from the other builds, however they look there', () => {
    const news = told(pending('a'), pending('b'));

    expect(isKnownFrom(news, [told(other('a'), other('b'), other('c'))])).toBe(true);
    expect(isKnownFrom(news, [told(other('a')), null, told(other('b'))])).toBe(true);
    expect(isKnownFrom(told(broken('a')), [told(broken('a'))])).toBe(true);
  });

  it('does not know a story only this build has, nor from news of another kind', () => {
    const news = told(pending('a'), pending('b'));

    expect(isKnownFrom(news, [])).toBe(false);
    expect(isKnownFrom(news, [told(other('a'))])).toBe(false);
    expect(isKnownFrom(news, [told(broken('a'), pending('b'))])).toBe(false);
    expect(isKnownFrom(told(broken('a')), [told(pending('a'))])).toBe(false);
  });

  it('never takes a run that did not finish for known', () => {
    const died = newsOf([], { kind: 'gave_up' });

    expect(died && isKnownFrom(died, [died])).toBe(false);
  });
});
