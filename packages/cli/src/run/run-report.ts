import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { checkRunName, isReviewable, type Snapshot } from '@targus/core';

import { cliVersion } from '../version.ts';
import type { RunBuildOutput } from './run-build.ts';

/** A published build with its stories as the server stored them. */
export interface PublishedBuild {
  readonly output: RunBuildOutput;
  readonly snapshots: readonly Snapshot[];
}

/** Whether the story holds the check back: a change that nobody approved. */
const isOpen = (story: Snapshot): boolean => isReviewable(story) && story.review !== 'approved';

function storyReport(story: Snapshot) {
  const { storyId, variant, title, name, state, review, diffPixels, error } = story;
  return { storyId, variant, title, name, state, review, diffPixels, error };
}

function buildReport({ output, snapshots }: PublishedBuild) {
  const { build, request, response, baselineBuild, counts } = output;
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
    stories: snapshots.map(storyReport),
  };
}

/** How the run ended: `error` says why a platform was not published, and is null when all were. */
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
    errors: stories.filter(({ state }) => state === 'error').length,
    skipped: stories.filter(({ state }) => state === 'skipped').length,
  };
}

/** `--junit-report`: a test suite per build and a test per story, for the CI's own test view. */
export function junitReport(builds: readonly PublishedBuild[]): string {
  const suites = builds.map(({ output, snapshots }) => {
    const cases = snapshots.map((story) => testCase(story, output.response.reviewUrl)).join('');
    const attributes = { name: checkRunName(output.request), ...tally(snapshots) };
    return `  ${element('testsuite', attributes, `\n${cases}  `)}\n`;
  });
  const total = { name: 'targus', ...tally(builds.flatMap(({ snapshots }) => snapshots)) };
  const body = element('testsuites', total, `\n${suites.join('')}`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`;
}

/** Write a report where the flag says, making its directory. */
export async function writeReport(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, text);
}
