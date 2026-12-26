import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { emptyTally } from '../build-status.ts';
import { BuildStatus, Platform } from '../contracts/build.ts';
import { baselineResolutionCases } from './baseline-resolution-cases.ts';
import {
  baselineShaOrder,
  canBeBaseline,
  resolveBaseline,
  type BaselineCandidate,
} from './resolve-baseline.ts';

const a = 'a'.repeat(40);
const b = 'b'.repeat(40);
const c = 'c'.repeat(40);

/** A signed-off iOS build on `a`. */
const passed: BaselineCandidate = {
  id: 'b1',
  sha: a,
  status: 'passed',
  createdAt: '2026-11-01T00:00:00.000Z',
  platform: 'ios',
  target: '',
  baselineBuildId: null,
  abandonedAt: null,
  prunedAt: null,
  partial: false,
  tally: emptyTally,
};

describe('baselineShaOrder', () => {
  it('puts the merge base first, then the ancestors in order', () => {
    expect(baselineShaOrder(a, [b, c])).toEqual([a, b, c]);
  });

  it('drops duplicates, keeping the first position', () => {
    expect(baselineShaOrder(a, [a, b, b, c, a])).toEqual([a, b, c]);
  });

  it('is empty without a merge base', () => {
    expect(baselineShaOrder(null, [b, c])).toEqual([]);
  });
});

describe('resolveBaseline', () => {
  it.each(baselineResolutionCases)('$name', (testCase) => {
    const order = baselineShaOrder(testCase.mergeBaseSha, testCase.ancestors);
    const { platform, target = '', candidates, expectedBuildId } = testCase;

    expect(resolveBaseline({ platform, target }, order, candidates)?.id ?? null).toBe(
      expectedBuildId,
    );
  });

  it('returns the candidate object itself, with any extra fields', () => {
    const candidate = { ...passed, number: 7 };

    expect(resolveBaseline({ platform: 'ios', target: '' }, [a], [candidate])).toBe(candidate);
  });
});

const shaArb = fc.constantFrom(a, b, c, 'd'.repeat(40), 'e'.repeat(40));
const candidateArb: fc.Arbitrary<BaselineCandidate> = fc.record({
  id: fc.string({ minLength: 1, maxLength: 4 }),
  sha: shaArb,
  status: fc.constantFrom(...BuildStatus.options),
  createdAt: fc
    .integer({ min: 0, max: 10 })
    .map((day) => new Date(Date.UTC(2026, 10, 1 + day)).toISOString()),
  platform: fc.constantFrom(...Platform.options),
  target: fc.constantFrom('', 'dark'),
  baselineBuildId: fc.constantFrom(null, 'earlier'),
  abandonedAt: fc.constantFrom(null, '2026-11-01T02:00:00.000Z'),
  prunedAt: fc.constantFrom(null, '2026-11-01T02:00:00.000Z'),
  partial: fc.boolean(),
  tally: fc.constant(emptyTally),
});

describe('canBeBaseline', () => {
  it.each(BuildStatus.options)('takes a %s build with nothing accepted if signed off', (status) => {
    const signedOff = status === 'passed' || status === 'accepted';

    expect(canBeBaseline({ ...passed, status })).toBe(signedOff);
  });
});

describe('resolveBaseline properties', () => {
  it('returns null or a build of the scope that can be one, on the earliest sha with one', () => {
    fc.assert(
      fc.property(
        fc.record({
          platform: fc.constantFrom(...Platform.options),
          target: fc.constantFrom('', 'dark'),
        }),
        fc.array(shaArb, { maxLength: 6 }),
        fc.array(candidateArb, { maxLength: 12 }),
        (scope, order, candidates) => {
          const eligible = (x: BaselineCandidate): boolean =>
            x.platform === scope.platform && x.target === scope.target && canBeBaseline(x);
          const chosen = resolveBaseline(scope, order, candidates);
          const first = order.find((sha) => candidates.some((x) => x.sha === sha && eligible(x)));

          expect(chosen?.sha).toBe(first);
          expect(chosen === null || (candidates.includes(chosen) && eligible(chosen))).toBe(true);
        },
      ),
    );
  });
});
