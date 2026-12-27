import {
  TargusError,
  type GetStoryHistoryQuery,
  type GetStoryHistoryResponse,
  type StoryHistoryEntry,
} from '@targus/core';

import { decodeBuildCursor, encodeBuildCursor } from '../ports/build-page.ts';
import type { BuildRecord, StoryHistoryRecord } from '../ports/build-repository.ts';
import { requireProjectAccess } from './access.service.ts';
import { withSummary } from './build.service.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';

type HistoryDeps = Pick<
  ServiceDeps,
  'builds' | 'clock' | 'github' | 'log' | 'memberships' | 'projects'
>;

/** How many builds one page looks through; a pull request pushed often repeats itself in most. */
const buildsPerPage = 100;

/** What was captured where: builds of other lines, targets or devices come in between. */
export function lineOf(build: BuildRecord): string {
  const { prNumber, branch, platform, target, device, appearance } = build;
  return JSON.stringify([prNumber ?? branch, platform, target, device, appearance]);
}

/** What an entry tells the reader; no two captures of an unstable story are the same image. */
function eventOf({ snapshot }: StoryHistoryRecord): string {
  const { state, review, baselineHash, imageHash } = snapshot;
  return JSON.stringify(state === 'unstable' ? [state] : [state, review, baselineHash, imageHash]);
}

/** One line's latest entry so far, which an older build that shows the same is folded into. */
interface OpenEntry {
  readonly event: string;
  readonly repeatedIn: string[];
}

/** The entries of `records`, newest first, up to `limit`, and how many records they took. */
function toEntries(
  records: readonly StoryHistoryRecord[],
  limit: number,
): { readonly entries: StoryHistoryEntry[]; readonly read: number } {
  const entries: StoryHistoryEntry[] = [];
  const latest = new Map<string, OpenEntry>();
  let read = 0;
  for (const record of records) {
    const line = lineOf(record.build);
    const event = eventOf(record);
    const open = latest.get(line);
    if (open?.event === event) {
      open.repeatedIn.push(record.snapshot.id);
    } else {
      if (entries.length === limit) break;
      const repeatedIn: string[] = [];
      const { build } = withSummary(record.build);
      entries.push({ build, snapshot: record.snapshot, repeatedIn });
      latest.set(line, { event, repeatedIn });
    }
    read += 1;
  }
  return { entries, read };
}

/**
 * `GET /api/projects/:id/history`: where one story of one platform stopped being `unchanged`, of
 * one target or of all of them, across the project's builds on every branch, newest first. Builds of one pull request or branch
 * that show the same change one after another make one entry. A story no build has captured has an
 * empty history rather than an error.
 */
export async function getStoryHistory(
  deps: HistoryDeps,
  reviewer: Reviewer,
  projectId: string,
  query: GetStoryHistoryQuery,
): Promise<GetStoryHistoryResponse> {
  const project = await deps.projects.findById(projectId);
  if (project === null) throw new TargusError('not_found', `no project ${projectId}`);
  await requireProjectAccess(deps, { kind: 'reviewer', reviewer }, project);
  const { limit, cursor, target, ...story } = query;
  const before = cursor === undefined ? undefined : decodeBuildCursor(cursor);
  // One more than a page, which only says whether there is another.
  const page = { limit: buildsPerPage + 1, before, target };
  const records = await deps.builds.listStoryHistory(project.id, story, page);
  const { entries, read } = toEntries(records.slice(0, buildsPerPage), limit);
  const last = records[read - 1];
  const isMore = read < records.length && last !== undefined;
  return { entries, nextCursor: isMore ? encodeBuildCursor(last.build.number) : null };
}
