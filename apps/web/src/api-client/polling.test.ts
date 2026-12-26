import { describe, expect, it } from 'vitest';

import { mainBuild, prBuild } from '../test/fixtures.ts';
import { uploadPollInterval } from './polling.ts';

const createdAt = '2026-11-02T09:00:00Z';
const at = (time: string): number => Date.parse(`2026-11-02T${time}Z`);

describe('uploadPollInterval', () => {
  it('never polls for builds that have finished', () => {
    expect(uploadPollInterval([], at('09:00:00'))).toBe(false);
    expect(uploadPollInterval([mainBuild, prBuild], at('09:00:00'))).toBe(false);
  });

  it('polls while one uploads, and less often once it has run for an hour', () => {
    const builds = [mainBuild, { status: 'in_progress', createdAt } as const];
    expect(uploadPollInterval(builds, at('09:10:00'))).toBe(5_000);
    expect(uploadPollInterval(builds, at('10:00:00'))).toBe(60_000);
  });
});
