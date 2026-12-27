import { describe, expect, it } from 'vitest';

import { createFakeTargusApi } from '../run/targus-api.fake.ts';
import type { RunTarget } from '../run/run-targets.ts';
import { chooserFor } from './choose-for-target.ts';
import { fakeModules } from './modules.fake.ts';

const sha = 'a'.repeat(40);

/** The baseline a run of `target` asks for. */
async function placeAskedFor(target: RunTarget) {
  const api = createFakeTargusApi();
  const { choose, report } = chooserFor(target, {
    ...{ api, onlyChanged: true, log: () => undefined },
    git: { sha, mergeBaseSha: null, ancestors: [] },
    ci: {
      ...{ branch: 'feature/x', prNumber: 3, trigger: 'pr', isBranchProven: true },
      ...{ url: null, commit: null },
    },
  });
  await choose?.({ modules: fakeModules() });
  const [asked] = api.callsOf('findBaseline');
  return { place: asked?.request, report: report() };
}

describe('chooserFor', () => {
  it.each<[RunTarget, object]>([
    [
      { kind: 'ios', udid: 'SIM', app: 'A.app', appearance: 'dark' },
      { platform: 'ios', target: 'dark' },
    ],
    [
      { kind: 'ios', udid: 'SIM', app: 'A.app', appearance: 'dark', buildTarget: 'ipad' },
      { platform: 'ios', target: 'ipad' },
    ],
    [
      { kind: 'web', storybook: 'sb', viewport: { width: 390, height: 844 }, pixelRatio: 1 },
      { platform: 'web', target: '' },
    ],
  ])('asks for the baseline the build of %j will get', async (target, place) => {
    expect(await placeAskedFor(target)).toMatchObject({
      place: { ...place, branch: 'feature/x', prNumber: 3 },
      report: { capturedEverything: 'there is no baseline yet' },
    });
  });

  it('chooses nothing for a capture made earlier', async () => {
    expect(await placeAskedFor({ kind: 'dir', dir: 'capture' })).toEqual({
      place: undefined,
      report: null,
    });
  });
});
