import { describe, expect, it } from 'vitest';

import { createRecordingGitHub, type RecordingGitHub } from '../../test/support/github-recorder.ts';

import { asProject } from '../../test/support/in-memory.ts';
import { because, countedAs, lastCheck, unchanged } from '../../test/support/quarantine.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { listSnapshots } from './build.service.ts';
import { quarantineStory, releaseStory } from './quarantine.service.ts';

type Setup = Awaited<ReturnType<typeof reviewedProject>>;

/** Builds `b0` to `b6` with the same stories, two more than a quarantine reaches at once. */
async function sevenPullRequests(
  { deps, project }: Setup,
  snapshots: Parameters<typeof reviewableBuild>[3],
): Promise<void> {
  for (let index = 0; index < 7; index += 1) {
    const id = `b${String(index)}`;
    await reviewableBuild(deps, project, id, snapshots, { prNumber: index + 1 });
  }
}

describe('a build the quarantine did not reach', () => {
  it('is counted again when somebody reads its snapshots, and only then', async () => {
    const setup = await reviewedProject('q-many');
    const { deps, project, octocat } = setup;
    await sevenPullRequests(setup, [changed('a', '2')]);
    await quarantineStory(deps, octocat, 'b6-a', because('flaky'));
    expect(await countedAs(setup, 'b0')).toEqual(['pending', 0]);
    expect(await countedAs(setup, 'b1')).toEqual(['passed', 1]);

    await listSnapshots(deps, asProject(project), 'b0');
    await Promise.all(deps.deferred);

    expect(await countedAs(setup, 'b0')).toEqual(['passed', 1]);
    expect(lastCheck(setup, 'b0')).toContain('1 quarantined');
    const sent = setup.github.updates.length;
    await listSnapshots(deps, asProject(project), 'b0');
    await Promise.all(deps.deferred);
    expect(setup.github.updates).toHaveLength(sent);
  });

  it('is counted again when as many stories are quarantined as before, but other ones', async () => {
    const setup = await reviewedProject('q-swap');
    const { deps, project, octocat } = setup;
    const broken = { storyId: 'e', state: 'error', imageHash: null, error: 'boom' } as const;
    const read = () => listSnapshots(deps, asProject(project), 'b0');
    await sevenPullRequests(setup, [changed('a', '2'), broken]);
    await quarantineStory(deps, octocat, 'b6-a', because('flaky'));
    await read();
    expect(await countedAs(setup, 'b0')).toEqual(['failed', 1]);

    await releaseStory(deps, octocat, 'b6-a');
    await quarantineStory(deps, octocat, 'b6-e', because('flaky'));
    await read();

    expect(await countedAs(setup, 'b0')).toEqual(['pending', 1]);
  });
});

/** A GitHub that takes no update until it is told to. */
function slowGitHub() {
  const github = createRecordingGitHub(['octocat', 'hubot']);
  const state = { answer: (): void => undefined, waiting: Promise.resolve() };
  const slow: RecordingGitHub = {
    ...github,
    updateCheckRun: async (...update) => {
      await state.waiting;
      return github.updateCheckRun(...update);
    },
  };
  const stop = (): void => {
    state.waiting = new Promise((resolve) => {
      state.answer = resolve;
    });
  };
  return {
    github: slow,
    stop,
    answer: () => {
      state.answer();
    },
  };
}

describe('reading a build that has to be counted again', () => {
  it('does not wait for GitHub', async () => {
    const { github, stop, answer } = slowGitHub();
    const setup = await reviewedProject('q-slow', github);
    const { deps, project, octocat } = setup;
    await sevenPullRequests(setup, [changed('a', '2')]);
    await quarantineStory(deps, octocat, 'b6-a', because('flaky'));
    stop();

    const { snapshots } = await listSnapshots(deps, asProject(project), 'b0');

    expect(snapshots).toHaveLength(1);
    expect(await countedAs(setup, 'b0')).toEqual(['passed', 1]);
    expect(lastCheck(setup, 'b0')).toBeUndefined();
    answer();
    await Promise.all(deps.deferred);
    expect(lastCheck(setup, 'b0')).toContain('1 quarantined');
  });
});

describe('the builds a quarantine reaches', () => {
  it('are not those that a newer build has replaced', async () => {
    const setup = await reviewedProject('q-replaced');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'open', [changed('a', '2')], { prNumber: 1 });
    // Pull requests whose newest build is fine take none of the five places.
    for (let pr = 10; pr < 16; pr += 1) {
      const line = { prNumber: pr };
      await reviewableBuild(deps, project, `old${String(pr)}`, [changed('a', '2')], line);
      await reviewableBuild(deps, project, `new${String(pr)}`, [unchanged], line);
    }
    await reviewableBuild(deps, project, 'seen', [changed('a', '2')], { prNumber: 99 });

    await quarantineStory(deps, octocat, 'seen-a', because('flaky'));

    expect(await countedAs(setup, 'open')).toEqual(['passed', 1]);
    expect(await countedAs(setup, 'old10')).toEqual(['pending', 0]);
    expect(lastCheck(setup, 'old10')).toBeUndefined();
  });

  it('do not ask for a review again when a story is released once it is fixed', async () => {
    const setup = await reviewedProject('q-fixed');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'flaky', [changed('a', '2')]);
    await quarantineStory(deps, octocat, 'flaky-a', because('flaky'));
    await reviewableBuild(deps, project, 'fixed', [unchanged]);
    const sent = setup.github.updates.length;

    // As the list of quarantined stories does it: by the last build the story differed in.
    const answer = await releaseStory(deps, octocat, 'flaky-a');

    expect(answer).toMatchObject({ quarantine: null, summary: { status: 'passed' } });
    expect(await countedAs(setup, 'flaky')).toEqual(['passed', 1]);
    expect(setup.github.updates).toHaveLength(sent);

    // Whoever opens that build still sees it as its stories are.
    await listSnapshots(deps, asProject(project), 'flaky');
    expect(await countedAs(setup, 'flaky')).toEqual(['pending', 0]);
  });
});
