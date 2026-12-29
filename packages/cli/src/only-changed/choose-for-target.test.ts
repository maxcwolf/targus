import { describe, expect, it } from 'vitest';

import { createFakeTargusApi } from '../run/targus-api.fake.ts';
import { prepareTargets, type PreparedTarget } from '../run/prepare-target.ts';
import type { RunTarget } from '../run/run-targets.ts';
import { fakeMac } from '../run/this-mac.fake.ts';
import { chooserFor } from './choose-for-target.ts';
import { fakeModules } from './modules.fake.ts';

const sha = 'a'.repeat(40);

async function prepare(target: RunTarget): Promise<PreparedTarget> {
  const exec = () => Promise.reject(new Error('no exec in tests'));
  const [prepared] = await prepareTargets([target], { ...fakeMac, exec });
  if (prepared === undefined) throw new Error('nothing was prepared');
  return prepared;
}

/** The baseline a run of `prepared` asks for. */
async function placeAskedFor(prepared: PreparedTarget) {
  const api = createFakeTargusApi();
  const { choose, report } = chooserFor(prepared, {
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
      { kind: 'ios', simulator: { udid: 'SIM' }, app: 'A.app', appearance: 'dark' },
      { platform: 'ios', target: 'dark' },
    ],
    [
      {
        kind: 'ios',
        simulator: { udid: 'SIM' },
        app: 'A.app',
        appearance: 'dark',
        buildTarget: 'ipad',
      },
      { platform: 'ios', target: 'ipad' },
    ],
    [
      { kind: 'web', storybook: 'sb', viewport: { width: 390, height: 844 }, pixelRatio: 1 },
      { platform: 'web', target: '' },
    ],
  ])('asks for the baseline the build of %j will get', async (target, place) => {
    expect(await placeAskedFor(await prepare(target))).toMatchObject({
      place: { ...place, branch: 'feature/x', prNumber: 3 },
      report: { capturedEverything: 'there is no baseline yet' },
    });
  });

  it('chooses nothing for a capture made earlier', async () => {
    const captured: PreparedTarget = {
      target: { kind: 'dir', dir: 'capture' },
      scope: { platform: 'ios', target: '' },
      device: 'iPhone 16',
    };

    expect(await placeAskedFor(captured)).toEqual({ place: undefined, report: null });
  });
});
