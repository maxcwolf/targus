import {
  BuildCommentsResponse,
  CommentThreadResponse,
  defaultFeatureFlags,
  ListCommentsResponse,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newProject } from '../../test/support/fixtures.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import {
  addComment,
  countComments,
  editComment,
  listComments,
  replyToThread,
  resolveThread,
} from './comment.service.ts';
import type { ServiceDeps } from './deps.ts';
import { reviewSnapshot } from './review.service.ts';

/** Two builds of a pull request that show the same change, `b1-a` and `b2-a`. */
async function setup(key: string) {
  const reviewed = await reviewedProject(key);
  const { deps, project } = reviewed;
  await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
  await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);
  return reviewed;
}

describe('a thread', () => {
  it('is opened, answered, resolved and opened again by anybody of the org', async () => {
    const { deps, octocat, hubot } = await setup('cs-a');

    const opened = await addComment(deps, octocat, 'b1-a', 'Is <b>this</b> meant?');
    expect(CommentThreadResponse.parse(opened)).toEqual(opened);
    const { id } = opened.thread;
    deps.clock.advance(1000);
    const answered = await replyToThread(deps, hubot, id, 'Yes');
    expect(answered.thread).toMatchObject({ snapshotId: 'b1-a', build: { id: 'b1', number: 1 } });
    expect(answered.thread.comments.map(({ author, body }) => [author.login, body])).toEqual([
      ['octocat', 'Is <b>this</b> meant?'],
      ['hubot', 'Yes'],
    ]);

    const { thread } = await resolveThread(deps, hubot, id, true);
    expect(thread).toMatchObject({
      resolvedBy: 'hubot',
      resolvedAt: deps.clock.now().toISOString(),
    });
    deps.clock.advance(1000);
    expect((await resolveThread(deps, octocat, id, true)).thread).toEqual(thread);
    const reopened = await resolveThread(deps, octocat, id, false);
    expect(reopened.thread).toMatchObject({ resolvedAt: null, resolvedBy: null });
  });

  it('is opened again by a reply from a page that did not know it was resolved', async () => {
    const { deps, octocat, hubot } = await setup('cs-i');
    const { thread } = await addComment(deps, octocat, 'b1-a', 'Too low');
    await resolveThread(deps, hubot, thread.id, true);

    const answered = await replyToThread(deps, octocat, thread.id, 'Not fixed: still too low');

    expect(answered.thread).toMatchObject({ resolvedAt: null, resolvedBy: null });
    const counts = await countComments(deps, octocat, 'b2');
    expect(counts.snapshots).toMatchObject([{ snapshotId: 'b2-a', unresolved: 1 }]);
  });
});

describe('a thread in later builds', () => {
  it('is shown on its story until it is resolved', async () => {
    const { deps, octocat, project } = await setup('cs-b');
    const { thread } = await addComment(deps, octocat, 'b1-a', 'Too low');
    deps.clock.advance(1000);
    await addComment(deps, octocat, 'b2-a', 'Still too low');
    const bodies = async (snapshotId: string) => {
      const listed = await listComments(deps, octocat, snapshotId);
      expect(ListCommentsResponse.parse(listed)).toEqual(listed);
      return listed.threads.map(({ comments }) => comments[0]?.body);
    };

    expect(await bodies('b2-a')).toEqual(['Too low', 'Still too low']);
    expect(await bodies('b1-a')).toEqual(['Too low']);
    await resolveThread(deps, octocat, thread.id, true);
    // Where it was resolved it can be opened again; the builds made from now on are rid of it.
    expect(await bodies('b2-a')).toEqual(['Too low', 'Still too low']);
    deps.clock.advance(1000);
    await reviewableBuild(deps, project, 'b3', [changed('a', '3')]);
    expect(await bodies('b3-a')).toEqual(['Still too low']);
  });
});

describe('the counts of a build', () => {
  it('add up the threads of each snapshot, with those carried over to it', async () => {
    const { deps, octocat, hubot, project } = await setup('cs-h');
    const { thread } = await addComment(deps, octocat, 'b1-a', 'Too low');
    await replyToThread(deps, hubot, thread.id, 'By how much?');
    const second = await addComment(deps, octocat, 'b2-a', 'Too wide');
    await resolveThread(deps, octocat, second.thread.id, true);
    await reviewableBuild(deps, project, 'b3', [changed('b', '3')]);

    const counts = await countComments(deps, octocat, 'b2');

    expect(BuildCommentsResponse.parse(counts)).toEqual(counts);
    expect(counts).toEqual({ snapshots: [{ snapshotId: 'b2-a', comments: 3, unresolved: 1 }] });
    expect(await countComments(deps, octocat, 'b3')).toEqual({ snapshots: [] });
  });
});

describe('a comment', () => {
  it('is changed by its author only, and says when', async () => {
    const { deps, octocat, hubot } = await setup('cs-c');
    const { thread } = await addComment(deps, octocat, 'b1-a', 'Teh icon');
    const reply = await replyToThread(deps, octocat, thread.id, 'And teh text');
    const replyId = reply.thread.comments[1]?.id ?? '';
    deps.clock.advance(1000);

    await expect(editComment(deps, hubot, thread.id, 'Mine')).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect((await editComment(deps, octocat, thread.id, 'Teh icon')).thread).toEqual(reply.thread);
    const edited = await editComment(deps, octocat, replyId, 'And the text');
    expect(edited.thread.comments).toMatchObject([
      { body: 'Teh icon', editedAt: null },
      { body: 'And the text', editedAt: deps.clock.now().toISOString() },
    ]);
  });

  it('is refused where there is nothing to comment on', async () => {
    const { deps, octocat } = await setup('cs-d');
    const { thread } = await addComment(deps, octocat, 'b1-a', 'One');
    const reply = await replyToThread(deps, octocat, thread.id, 'Two');
    const replyId = reply.thread.comments[1]?.id ?? '';

    for (const refused of [
      addComment(deps, octocat, 'none', 'x'),
      listComments(deps, octocat, 'none'),
      replyToThread(deps, octocat, 'none', 'x'),
      editComment(deps, octocat, 'none', 'x'),
      resolveThread(deps, octocat, 'none', true),
    ]) {
      await expect(refused).rejects.toMatchObject({ code: 'not_found' });
    }
    await expect(replyToThread(deps, octocat, replyId, 'x')).rejects.toMatchObject({
      code: 'bad_request',
    });
    await expect(resolveThread(deps, octocat, replyId, true)).rejects.toMatchObject({
      code: 'bad_request',
    });
  });
});

describe('the reason of a denial', () => {
  const withComments = (deps: ServiceDeps, comments = true): ServiceDeps => ({
    ...deps,
    config: { ...deps.config, features: { ...defaultFeatureFlags(), comments } },
  });

  it('is kept as a comment, also when it is given afterwards', async () => {
    const { deps, octocat } = await setup('cs-e');

    await reviewSnapshot(withComments(deps), octocat, 'b1-a', 'deny', 'The icon overlaps');
    await reviewSnapshot(withComments(deps), octocat, 'b1-a', 'deny', 'And the text is cut');

    const { threads } = await listComments(deps, octocat, 'b2-a');
    expect(threads.map(({ comments }) => comments)).toMatchObject([
      [{ kind: 'denial', body: 'The icon overlaps', author: { login: 'octocat' } }],
      [{ kind: 'denial', body: 'And the text is cut' }],
    ]);
  });

  it('that cannot be stored holds back neither the check nor the later builds', async () => {
    const { deps, github, octocat } = await setup('cs-g');
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect(await deps.builds.findSnapshotById('b2-a')).toMatchObject({ review: 'approved' });
    deps.comments.create = () => Promise.reject(new Error('the database is away'));

    await expect(
      reviewSnapshot(withComments(deps), octocat, 'b1-a', 'deny', 'The icon overlaps'),
    ).rejects.toThrow('the database is away');

    expect(await deps.builds.findSnapshotById('b2-a')).toMatchObject({ review: 'pending' });
    expect((await deps.builds.findAnyById('b1'))?.checkDueAt).toBeNull();
    const states = github.updates.map(({ state }) => state);
    expect(states).toContainEqual(expect.objectContaining({ conclusion: 'failure' }));
  });

  it('is refused, with the denial, while comments are off', async () => {
    const { deps, octocat } = await setup('cs-f');

    await expect(
      reviewSnapshot(withComments(deps, false), octocat, 'b1-a', 'deny', 'The icon overlaps'),
    ).rejects.toMatchObject({ code: 'not_found' });

    expect(await deps.builds.findSnapshotById('b1-a')).toMatchObject({ review: 'pending' });
    expect(deps.comments.all).toEqual([]);
  });
});

describe('the comments of another org', () => {
  it('cannot be read, answered, changed or resolved', async () => {
    const { deps, octocat, hubot } = await setup('cs-g');
    const { thread } = await addComment(deps, octocat, 'b1-a', 'Secret');
    // From now on GitHub says that hubot is a member of nothing.
    deps.github.isOrgMember = () => Promise.resolve(false);
    await deps.projects.create(newProject('cs-other', { installationId: 43 }));

    for (const refused of [
      listComments(deps, hubot, 'b1-a'),
      countComments(deps, hubot, 'b1'),
      addComment(deps, hubot, 'b1-a', 'x'),
      replyToThread(deps, hubot, thread.id, 'x'),
      editComment(deps, hubot, thread.id, 'x'),
      resolveThread(deps, hubot, thread.id, true),
    ]) {
      await expect(refused).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect(deps.comments.all).toMatchObject([{ body: 'Secret', resolved: null }]);
  });
});
