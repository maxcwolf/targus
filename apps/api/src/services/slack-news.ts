import { buildNews, isKnownFrom, type BuildNews } from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { summaryOf } from './build-lifetime.ts';
import { reviewUrlOf } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';
import { isIn, quarantineOf } from './quarantine.ts';

// To the people in a channel a push is one thing, however many devices and platforms show it, each
// with a build of its own (ADR 0063). So they hear of a change once for each commit, and of the
// approval when nothing of the commit waits any more. A server gets the news of every build.

type SlackDeps = Pick<ServiceDeps, 'builds' | 'clock' | 'config' | 'quarantine'>;

/** The other builds that show how the commit of `build` stands, on its pull request or branch. */
async function othersOfCommit(deps: SlackDeps, build: BuildRecord): Promise<BuildRecord[]> {
  const { branch, prNumber, projectId, sha } = build;
  const line = prNumber === null ? { branch } : { prNumber };
  const builds = await deps.builds.listNewestOnLine(projectId, line);
  return builds.filter((other) => other.sha === sha && other.id !== build.id);
}

/** What there was to tell of `build`, from its snapshots as they now are. */
async function newsOf(
  deps: SlackDeps,
  project: Project,
  build: BuildRecord,
): Promise<BuildNews | null> {
  const [snapshots, quarantined] = await Promise.all([
    deps.builds.listSnapshots(build.id),
    quarantineOf(deps, build),
  ]);
  const url = reviewUrlOf(deps, build.id);
  const at = deps.clock.now();
  const of = { project, build, url, snapshots, isQuarantined: isIn(quarantined), at };
  return buildNews(of, { kind: 'results' });
}

/** Whether the channel has heard `news` of `build` from an earlier build of the commit. */
async function isTold(
  deps: SlackDeps,
  project: Project,
  build: BuildRecord,
  news: BuildNews,
): Promise<boolean> {
  if (news.storyIds.length === 0) return false;
  const status = news.state === 'failed' ? 'failed' : 'pending';
  // Only earlier ones: two builds that come in at once must not each leave it to the other. And only
  // those that can have had such news, since it takes their snapshots to know.
  const earlier = (await othersOfCommit(deps, build)).filter(
    (other) => other.number < build.number && summaryOf(other).status === status,
  );
  return isKnownFrom(news, await Promise.all(earlier.map((other) => newsOf(deps, project, other))));
}

/** Whether another build of the commit still needs a reviewer, or was denied. */
async function isHeldBack(deps: SlackDeps, build: BuildRecord): Promise<boolean> {
  const others = await othersOfCommit(deps, build);
  return others.some((other) => ['pending', 'denied'].includes(summaryOf(other).status));
}

/** `news` for a Slack channel: remembered like any other, but said only when it is new there. */
export async function slackNews(
  deps: SlackDeps,
  project: Project,
  build: BuildRecord,
  news: BuildNews,
): Promise<BuildNews> {
  if (news.event === null || news.settles || news.state === 'denied') return news;
  const isSilent =
    news.state === 'approved'
      ? await isHeldBack(deps, build)
      : await isTold(deps, project, build, news);
  return isSilent ? { ...news, event: null } : news;
}
