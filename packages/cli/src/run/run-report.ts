import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { checkRunName, isReviewable, isSetAside, type Snapshot } from '@targus/core';

import { cliVersion } from '../version.ts';
import type { OnlyChangedReport } from '../only-changed/choose-stories.ts';
import type { RunBuildOutput } from './run-build.ts';

/** A published build with its stories as the server stored them. */
export interface PublishedBuild {
  readonly output: RunBuildOutput & { readonly onlyChanged?: OnlyChangedReport | null };
  readonly snapshots: readonly Snapshot[];
}

/** Whether the story is a change that nobody approved, which holds the check back. */
const isOpen = (story: Snapshot): boolean =>
  isReviewable(story) && story.review !== 'approved' && !isSetAside(story);

/** Whether the story failed to render, which holds the check back too. */
const isBroken = (story: Snapshot): boolean => story.state === 'error' && !isSetAside(story);

function storyReport(story: Snapshot) {
  const { storyId, variant, title, name, state, review, diffPixels, error } = story;
  const quarantined = story.quarantine !== undefined;
  return { storyId, variant, title, name, state, review, diffPixels, error, quarantined };
}

function buildReport({ output, snapshots }: PublishedBuild) {
  const { build, request, response, baselineBuild, counts, onlyChanged = null } = output;
  const { status, pendingCount, deniedCount, errorCount } = response.summary;
  return {
    id: build.id,
    number: build.number,
    platform: request.platform,
    target: request.target,
    sha: request.sha,
    branch: request.branch,
    prNumber: request.prNumber,
    status,
    pendingCount,
    deniedCount,
    errorCount,
    reviewUrl: response.reviewUrl,
    check: response.checkRun === null ? null : checkRunName(request),
    baseline: baselineBuild,
    counts,
    onlyChanged,
    stories: snapshots.map(storyReport),
  };
}

/** How the run ended: `error` says why it, or a platform of it, was not published; else null. */
export interface RunEnd {
  readonly exitCode: number;
  readonly error: string | null;
}

/** `--json`: the run for scripts. `version` changes when a field changes its meaning or goes. */
export function jsonReport(builds: readonly PublishedBuild[], { exitCode, error }: RunEnd): string {
  const report = { version: 1, cliVersion, exitCode, error, builds: builds.map(buildReport) };
  return `${JSON.stringify(report, null, 2)}\n`;
}

const entities: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

/** Text for XML, without an error's colours and the control characters XML cannot hold. */
function xml(text: string): string {
  return stripVTControlCharacters(text)
    .replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/[&<>"]/g, (character) => entities[character] ?? '');
}

function element(name: string, attributes: Record<string, string | number>, body = ''): string {
  const pairs = Object.entries(attributes).map(([key, value]) => ` ${key}="${xml(String(value))}"`);
  return `<${name}${pairs.join('')}${body === '' ? '/>' : `>${body}</${name}>`}`;
}

/** What JUnit has to say about the story; nothing when it passed. */
function verdict(story: Snapshot, reviewUrl: string): string {
  // A test runner would fail the job for a failure, and quarantine is there to keep it going.
  if (story.quarantine !== undefined && isSetAside(story)) {
    return element('skipped', {
      message: `${story.state}, quarantined: ${story.quarantine.reason}`,
    });
  }
  if (story.state === 'error') {
    const [message = ''] = (story.error ?? '').split('\n');
    return element('error', { message }, xml(story.error ?? ''));
  }
  if (story.state === 'skipped') return element('skipped', {});
  if (!isOpen(story)) return '';
  const review = story.review === 'denied' ? 'was denied' : 'waits for a review';
  return element('failure', { message: `${story.state}: ${review}` }, xml(reviewUrl));
}

function testCase(story: Snapshot, reviewUrl: string): string {
  const variant = story.variant === 'default' ? '' : ` (${story.variant})`;
  const names = {
    classname: story.title ?? story.storyId,
    name: `${story.name ?? story.storyId}${variant}`,
  };
  return `    ${element('testcase', names, verdict(story, reviewUrl))}\n`;
}

function tally(stories: readonly Snapshot[]) {
  return {
    tests: stories.length,
    failures: stories.filter(isOpen).length,
    errors: stories.filter(isBroken).length,
    skipped: stories.filter((story) => story.state === 'skipped' || isSetAside(story)).length,
  };
}

/** The run itself as a test that did not pass, so that its report is not all green, or empty. */
function runSuite(error: string): string {
  const [message = ''] = error.split('\n');
  const failed = element('error', { message }, xml(error));
  const test = element('testcase', { classname: 'targus', name: 'targus run' }, failed);
  const attributes = { name: 'targus run', tests: 1, failures: 0, errors: 1, skipped: 0 };
  return `  ${element('testsuite', attributes, `\n    ${test}\n  `)}\n`;
}

/**
 * `--junit-report`: a test suite per build and a test per story, for the CI's own test view, and one
 * for what kept the run from publishing everything.
 */
export function junitReport(
  builds: readonly PublishedBuild[],
  { error }: Pick<RunEnd, 'error'>,
): string {
  const suites = builds.map(({ output, snapshots }) => {
    const cases = snapshots.map((story) => testCase(story, output.response.reviewUrl)).join('');
    const attributes = { name: checkRunName(output.request), ...tally(snapshots) };
    return `  ${element('testsuite', attributes, `\n${cases}  `)}\n`;
  });
  const stories = tally(builds.flatMap(({ snapshots }) => snapshots));
  const own = error === null ? 0 : 1;
  if (error !== null) suites.push(runSuite(error));
  const total = { ...stories, tests: stories.tests + own, errors: stories.errors + own };
  const body = element('testsuites', { name: 'targus', ...total }, `\n${suites.join('')}`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`;
}

/** Write a report where the flag says, making its directory. */
export async function writeReport(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, text);
}
