import { describe, expect, it } from 'vitest';

import { CreateBuildRequest, CreateBuildResponse } from './index.ts';

describe('CreateBuildRequest idempotencyKey', () => {
  it('takes an optional idempotency key of printable ASCII', () => {
    const request = {
      sha: 'a'.repeat(40),
      branch: 'main',
      prNumber: null,
      mergeBaseSha: null,
      ancestors: [],
      trigger: 'main',
      device: 'iPhone 16',
      snapshots: [],
    };
    const keyed = (idempotencyKey: string) =>
      CreateBuildRequest.safeParse({ ...request, idempotencyKey }).success;

    expect(CreateBuildRequest.parse(request).idempotencyKey).toBeUndefined();
    expect(keyed('run-0f8c3e1a')).toBe(true);
    expect(keyed('k'.repeat(128))).toBe(true);
    expect([keyed(''), keyed('k'.repeat(129)), keyed('has space'), keyed('n\u00e9')]).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('CreateBuildRequest appearance', () => {
  const request = {
    sha: 'a'.repeat(40),
    branch: 'main',
    prNumber: null,
    mergeBaseSha: null,
    ancestors: [],
    trigger: 'main',
    device: 'iPhone 16',
    snapshots: [],
  };

  it('reads a request from a CLI that predates it as null', () => {
    expect(CreateBuildRequest.parse(request).appearance).toBeNull();
  });

  it('takes light or dark and nothing else', () => {
    const appearance = (value: unknown) =>
      CreateBuildRequest.safeParse({ ...request, appearance: value }).success;

    expect([appearance('light'), appearance('dark'), appearance(null)]).toEqual([true, true, true]);
    expect(appearance('auto')).toBe(false);
  });
});

describe('CreateBuildRequest platform and pixel ratio', () => {
  const request = {
    sha: 'a'.repeat(40),
    branch: 'main',
    prNumber: null,
    mergeBaseSha: null,
    ancestors: [],
    trigger: 'main',
    device: 'iPhone 16',
    snapshots: [],
  };
  const valid = (fields: object) => CreateBuildRequest.safeParse({ ...request, ...fields }).success;

  it('reads a request from a CLI that predates them as ios with no pixel ratio', () => {
    expect(CreateBuildRequest.parse(request)).toMatchObject({ platform: 'ios', pixelRatio: null });
  });

  it('takes a platform and a pixel ratio above 0 and at most 4', () => {
    const parsed = CreateBuildRequest.parse({ ...request, platform: 'web', pixelRatio: 2 });

    expect(parsed).toMatchObject({ platform: 'web', pixelRatio: 2 });
    expect([valid({ platform: 'android' }), valid({ pixelRatio: 4 })]).toEqual([true, true]);
    expect([
      valid({ platform: 'macos' }),
      valid({ pixelRatio: 0 }),
      valid({ pixelRatio: 5 }),
    ]).toEqual([false, false, false]);
  });
});

describe('why the stories of a build could not be measured', () => {
  const request = {
    ...{ sha: 'a'.repeat(40), branch: 'main', prNumber: null, mergeBaseSha: null, ancestors: [] },
    ...{ trigger: 'main', device: 'iPhone 16', snapshots: [] },
  };

  it('is null from a CLI that does not say, and cut, not refused, when it is long', () => {
    expect(CreateBuildRequest.parse(request).notMeasured).toBeNull();
    const long = CreateBuildRequest.parse({ ...request, notMeasured: 'x'.repeat(2000) });
    expect(long.notMeasured).toHaveLength(500);
  });
});

describe('CreateBuildResponse', () => {
  it('accepts a build with no baseline and requires a whole number of pixels as its limit', () => {
    const hash = 'b'.repeat(64);
    const response = {
      build: { id: 'build-1', number: 1 },
      baselineBuildId: null,
      baselines: [],
      missingImageHashes: [hash],
    };

    expect(CreateBuildResponse.parse({ ...response, maxDiffPixels: 20 })).toMatchObject({
      missingImageHashes: [hash],
      maxDiffPixels: 20,
    });
    expect(CreateBuildResponse.safeParse(response).success).toBe(false);
    for (const maxDiffPixels of [-1, 0.5, '20']) {
      expect(CreateBuildResponse.safeParse({ ...response, maxDiffPixels }).success).toBe(false);
    }
  });
});

describe('CreateBuildResponse.missingThumbnails', () => {
  it('is empty from a server that takes no thumbnails', () => {
    const response = {
      ...{ build: { id: 'build-1', number: 1 }, baselineBuildId: null, baselines: [] },
      ...{ missingImageHashes: [], maxDiffPixels: 20 },
    };
    const missingThumbnails = ['b'.repeat(64)];

    expect(CreateBuildResponse.parse(response).missingThumbnails).toEqual([]);
    expect(CreateBuildResponse.parse({ ...response, missingThumbnails })).toMatchObject({
      missingThumbnails,
    });
  });
});

describe('CreateBuildResponse.baselineBuild', () => {
  const response = {
    build: { id: 'build-2', number: 2 },
    baselineBuildId: 'build-1',
    baselines: [],
    missingImageHashes: [],
    maxDiffPixels: 20,
  };

  it('names the baseline by number and commit, and is null from a server that predates it', () => {
    const baselineBuild = { number: 1, sha: 'a'.repeat(40) };

    expect(CreateBuildResponse.parse(response).baselineBuild).toBeNull();
    expect(CreateBuildResponse.parse({ ...response, baselineBuild }).baselineBuild).toEqual(
      baselineBuild,
    );
  });
});

describe('CreateBuildRequest target and run details', () => {
  const request = {
    sha: 'a'.repeat(40),
    branch: 'main',
    prNumber: null,
    mergeBaseSha: null,
    ancestors: [],
    trigger: 'main',
    device: 'iPhone 16',
    snapshots: [],
  };

  it('reads a request from a CLI that predates them as the only target, saying nothing', () => {
    expect(CreateBuildRequest.parse(request)).toMatchObject({
      target: '',
      runtime: null,
      ciUrl: null,
      cliVersion: null,
    });
  });

  it('carries them, and refuses a target too long to show', () => {
    const details = {
      target: 'dark',
      runtime: 'iOS 26.0',
      ciUrl: 'https://ci.example.com/jobs/12',
      cliVersion: '0.4.0',
    };

    expect(CreateBuildRequest.parse({ ...request, ...details })).toMatchObject(details);
    expect(CreateBuildRequest.safeParse({ ...request, target: 'x'.repeat(65) }).success).toBe(
      false,
    );
  });
});
