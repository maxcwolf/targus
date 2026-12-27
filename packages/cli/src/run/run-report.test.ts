import { Snapshot } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { cliVersion } from '../version.ts';
import { fakeOutput } from './run-build-output.fake.ts';
import { jsonReport, junitReport } from './run-report.ts';

function story(storyId: string, fields: Partial<Snapshot> = {}): Snapshot {
  return Snapshot.parse({
    ...{
      id: storyId,
      buildId: 'b1',
      storyId,
      variant: 'default',
      title: 'UI/Button',
      name: 'Primary',
    },
    ...{ imageHash: null, width: null, height: null, baselineHash: null, diffHash: null },
    ...{
      diffRatio: null,
      state: 'unchanged',
      review: 'approved',
      reviewedBy: null,
      reviewedAt: null,
    },
    ...fields,
  });
}

const snapshots = [
  story('same'),
  story('approved', { state: 'changed', reviewedBy: 'octocat', reviewedAt: null }),
  story('open', { state: 'changed', review: 'pending', variant: 'dark', diffPixels: 90 }),
  story('denied', { state: 'new', review: 'denied', name: 'A "b" <c> & d' }),
  story('gone', { state: 'removed' }),
  story('lost', { state: 'removed', review: 'pending' }),
  story('left', { state: 'skipped', title: null, name: null }),
  story('broken', {
    state: 'error',
    review: 'pending',
    error: '\u001b[31mboom\u0000\u001b[0m\nat <App>',
  }),
];
const builds = [{ output: fakeOutput({}, { status: 'failed', errorCount: 1 }), snapshots }];

describe('junitReport', () => {
  it('has a failure per change that is not approved, an error per broken story', () => {
    const report = junitReport(builds, { error: null });

    expect(report.split('\n').slice(0, 4)).toEqual([
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<testsuites name="targus" tests="8" failures="3" errors="1" skipped="1">',
      '  <testsuite name="targus/ios" tests="8" failures="3" errors="1" skipped="1">',
      '    <testcase classname="UI/Button" name="Primary"/>',
    ]);
    const link = 'https://targus.test/builds/b1';
    expect(report).toContain(
      `name="Primary (dark)"><failure message="changed: waits for a review">${link}</failure>`,
    );
    expect(report).toContain('<testcase classname="left" name="left"><skipped/></testcase>');
    expect(report).toContain('<failure message="removed: waits for a review">');
  });

  it('counts a quarantined story as skipped, whatever became of it', () => {
    const quarantine = {
      reason: 'shows the <time>',
      by: { login: 'octocat', avatarUrl: 'https://avatars.test/octocat' },
      at: '2026-01-01T00:00:00.000Z',
    };
    const quarantined = [
      story('clock', { state: 'changed', review: 'pending', quarantine }),
      story('map', { state: 'error', review: 'pending', error: 'boom', quarantine }),
      story('steady', { quarantine }),
    ];

    const report = junitReport([{ output: fakeOutput(), snapshots: quarantined }], { error: null });

    expect(report).toContain('tests="3" failures="0" errors="0" skipped="2"');
    expect(report).toContain('<skipped message="changed, quarantined: shows the &lt;time&gt;"/>');
  });

  it('escapes what XML reserves and drops colours and control characters', () => {
    const report = junitReport(builds, { error: null });

    expect(report).toContain('name="A &quot;b&quot; &lt;c&gt; &amp; d"');
    expect(report).toContain('<error message="boom">boom\nat &lt;App&gt;</error>');
  });
});

describe('jsonReport', () => {
  it('says what each build is, how it was compared and what each story is', () => {
    const report = JSON.parse(jsonReport(builds, { exitCode: 1, error: null })) as {
      builds: { stories: unknown[] }[];
    };

    expect(report).toMatchObject({
      version: 1,
      cliVersion,
      exitCode: 1,
      error: null,
      builds: [
        {
          ...{ id: 'b1', number: 7, platform: 'ios', target: '', sha: 'a'.repeat(40) },
          ...{ branch: 'feature/x', prNumber: 3, status: 'failed' },
          ...{ pendingCount: 3, deniedCount: 0, errorCount: 1 },
          reviewUrl: 'https://targus.test/builds/b1',
          check: 'targus/ios',
          baseline: { number: 6, sha: 'b'.repeat(40) },
          counts: { unchanged: 10, changed: 2 },
        },
      ],
    });
    expect(report.builds[0]?.stories[2]).toEqual({
      ...{ storyId: 'open', variant: 'dark', title: 'UI/Button', name: 'Primary' },
      ...{ state: 'changed', review: 'pending', diffPixels: 90, error: null },
      quarantined: false,
    });
  });

  it('has no check when none was made', () => {
    const { response } = fakeOutput();
    const output = fakeOutput({ response: { ...response, checkRun: null } });

    expect(
      JSON.parse(jsonReport([{ output, snapshots: [] }], { exitCode: 0, error: null })),
    ).toMatchObject({
      builds: [{ check: null, stories: [] }],
    });
  });
});
