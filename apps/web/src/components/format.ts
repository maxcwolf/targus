import {
  type Platform,
  platformLabel,
  type Quarantine,
  type ReviewState,
  type SnapshotState,
} from '@targus/core/browser';

export { platformLabel, pullRequestUrl } from '@targus/core/browser';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** An absolute, locale-formatted timestamp (the UI never shows relative times). */
export function formatDateTime(iso: string): string {
  return dateFormat.format(new Date(iso));
}

/** "Quarantined by octocat on 2 Nov 2026, 11:00". */
export function quarantinedBy({ by, at }: Quarantine): string {
  return `Quarantined by ${by.login} on ${formatDateTime(at)}`;
}

const stateLabels: Record<SnapshotState, string> = {
  unchanged: 'Unchanged',
  changed: 'Changed',
  new: 'New',
  removed: 'Removed',
  unstable: 'Unstable',
  error: 'Error',
  skipped: 'Skipped',
};

/** What comparing a snapshot with its baseline found, in a word. */
export function stateLabel(state: SnapshotState): string {
  return stateLabels[state];
}

const reviewLabels: Record<ReviewState, string> = {
  pending: 'Unreviewed',
  approved: 'Approved',
  denied: 'Denied',
};

/** A reviewer's decision on a snapshot, in a word. */
export function reviewLabel(review: ReviewState): string {
  return reviewLabels[review];
}

/**
 * Where a build ran, e.g. `iOS · iPhone 16 · dark` (ADR 0036). A build from a CLI that did not
 * pin the appearance leaves it out (ADR 0035). The target is named when it says more than that.
 */
export function deviceLabel(build: {
  readonly platform: Platform;
  readonly device: string;
  readonly appearance: string | null;
  readonly target?: string;
}): string {
  const { platform, device, appearance, target } = build;
  const parts = [
    platformLabel(platform),
    device,
    appearance,
    target === appearance ? null : target,
  ];
  return parts.filter((part) => part !== null && part !== undefined && part !== '').join(' · ');
}

/** The 7-character abbreviation of a commit sha. */
export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/**
 * A 0..1 ratio as a percentage with two decimals, e.g. `1.23%`. A few pixels of a large capture are
 * less than that can show, and `0.00%` beside "Changed" would read as a mistake.
 */
export function formatPercent(ratio: number): string {
  if (ratio > 0 && ratio < 0.00005) return '<0.01%';
  return `${(ratio * 100).toFixed(2)}%`;
}

export function commitUrl(repo: string, sha: string): string {
  return `https://github.com/${repo}/commit/${sha}`;
}

/** A file of the repository as it is at a commit. */
export function fileUrl(repo: string, sha: string, file: string): string {
  const path = file.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${repo}/blob/${sha}/${path}`;
}

/** `1 change` / `3 changes`. */
export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

interface StateCounts {
  readonly unchanged: number;
  readonly changed: number;
  readonly new: number;
  readonly removed: number;
  readonly unstable: number;
  readonly error: number;
  readonly quarantined: number;
}

/**
 * The snapshots the build captured: all but the removed and skipped ones. A story captured in
 * several variants has as many, so this is not the number of stories.
 */
export function snapshotCount(counts: StateCounts): number {
  const { unchanged, changed, unstable, error, quarantined } = counts;
  return unchanged + changed + counts.new + unstable + error + quarantined;
}

/**
 * What the app calls changes, everywhere: changed and new. A removed story is counted as removed,
 * also in a build that lost so many that a reviewer has to confirm it.
 */
export function changeCount(counts: StateCounts): number {
  return counts.changed + counts.new;
}

/** `1 story` / `355 stories`. */
export function storyLabel(count: number): string {
  return `${count} ${count === 1 ? 'story' : 'stories'}`;
}
