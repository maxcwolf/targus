import { buildStatusFromTally, type SnapshotTally } from '../build-status.ts';
import type { Build, Platform } from '../contracts/build.ts';
import { platformLabel } from '../platform.ts';

// The one comment targus keeps on a pull request (ADR 0063). It is written from the newest builds as
// they are, so writing it twice does no harm.

/**
 * What one platform and target of a pull request came to, as the check of the commit says it: the
 * newest build of each device, taken together.
 */
export interface CommentedTarget {
  /** The build to open, and its address. */
  readonly build: Pick<Build, 'number' | 'platform' | 'sha' | 'target'>;
  readonly url: string;
  readonly tally: SnapshotTally;
  /** Whether one of the runs did not finish. */
  readonly unfinished: boolean;
  /** Whether there was anything to compare with. */
  readonly hasBaseline: boolean;
}

export interface PullRequestComment {
  readonly body: string;
  /** Whether something needs a person: a pull request that has no comment yet only gets one then. */
  readonly isWorthWriting: boolean;
}

/** The outcomes of a build, the worst first, as the headline and as the table say them. */
const outcomes = {
  unfinished: { headline: 'a run did not finish', result: 'Did not finish' },
  failed: { headline: 'stories failed to render', result: 'Failed' },
  denied: { headline: 'visual changes were denied', result: 'Denied' },
  pending: { headline: 'visual changes need review', result: 'Needs review' },
  accepted: { headline: 'visual changes are approved', result: 'Approved' },
  /** All that changed is quarantined. */
  setAside: { headline: 'nothing to review', result: 'Nothing to review' },
  passed: { headline: 'no visual changes', result: 'No visual changes' },
} as const;

type Outcome = keyof typeof outcomes;

const needsNobody: readonly Outcome[] = ['accepted', 'setAside', 'passed'];

const byUrgency = Object.keys(outcomes) as Outcome[];
const platformOrder: readonly Platform[] = ['ios', 'android', 'web'];
const maxRows = 20;

/** Finds the project's comment again among the others of the pull request. */
export function commentMarker(projectId: string): string {
  return `<!-- targus:${projectId} -->`;
}

/**
 * A name somebody typed, as text in a table cell. The space of no width keeps `@name` from
 * notifying anybody.
 */
function escaped(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/[\\`*_{}[\]()#+\-.!|<>~&]/g, '\\$&')
    .replaceAll('@', '@\u200b');
}

function outcomeOf({ tally, unfinished }: CommentedTarget): Outcome {
  if (unfinished) return 'unfinished';
  const { status } = buildStatusFromTally(tally);
  return status === 'passed' && tally.counts.quarantined > 0 ? 'setAside' : status;
}

/** Whether everything that waits is new because there is nothing to compare it with. */
const isFirstLook = (shown: CommentedTarget): boolean =>
  !shown.hasBaseline && outcomeOf(shown) === 'pending';

function changesText(shown: CommentedTarget): string {
  const { counts } = shown.tally;
  const parts = [
    [counts.changed, 'changed'],
    [counts.new, 'new'],
    [counts.removed, 'removed'],
    [counts.error, 'failed to render'],
    [counts.quarantined, 'quarantined'],
  ] as const;
  const counted = parts.filter(([count]) => count > 0).map(([count, what]) => `${count} ${what}`);
  return [...counted, ...(isFirstLook(shown) ? ['no baseline yet'] : [])].join(', ');
}

const shortSha = (sha: string): string => `\`${sha.slice(0, 7)}\``;

function row(shown: CommentedTarget, newestSha: string): string {
  const { build, url } = shown;
  const target = build.target === '' ? '' : ` (${escaped(build.target)})`;
  const from = build.sha === newestSha ? '' : `, from ${shortSha(build.sha)}`;
  const cells = [
    `${platformLabel(build.platform)}${target}`,
    `[${outcomes[outcomeOf(shown)].result}](${url})`,
    changesText(shown),
    `${build.number}${from}`,
  ];
  return `| ${cells.join(' | ')} |`;
}

function inOrder(a: CommentedTarget, b: CommentedTarget): number {
  const byPlatform =
    platformOrder.indexOf(a.build.platform) - platformOrder.indexOf(b.build.platform);
  if (byPlatform !== 0) return byPlatform;
  return a.build.target < b.build.target ? -1 : 1;
}

/** The worst of the rows, in words. */
function headlineOf(targets: readonly CommentedTarget[], worst: Outcome): string {
  const isFirst = targets.every((shown) => outcomeOf(shown) !== worst || isFirstLook(shown));
  return worst === 'pending' && isFirst
    ? 'no baseline yet, new stories need review'
    : outcomes[worst].headline;
}

/** The comment for what the targets of a pull request came to, or null when it has none. */
export function pullRequestComment(
  project: { readonly id: string; readonly name: string },
  targets: readonly CommentedTarget[],
): PullRequestComment | null {
  const [newest] = [...targets].sort((a, b) => b.build.number - a.build.number);
  if (newest === undefined) return null;
  const found = targets.map(outcomeOf);
  const worst = byUrgency.find((outcome) => found.includes(outcome)) ?? 'passed';
  const rows = [...targets].sort(inOrder).map((shown) => row(shown, newest.build.sha));
  const left = rows.length - maxRows;
  const body = [
    commentMarker(project.id),
    `**targus: ${headlineOf(targets, worst)}**`,
    '',
    '| Captured on | Result | Changes | Build |',
    '| --- | --- | --- | --- |',
    ...rows.slice(0, maxRows),
    ...(left > 0 ? ['', `${left} more not shown.`] : []),
    '',
    `<sub>${escaped(project.name)} at ${shortSha(newest.build.sha)}. ` +
      'This comment is updated as builds are reviewed.</sub>',
  ].join('\n');
  return { body, isWorthWriting: !needsNobody.includes(worst) };
}
