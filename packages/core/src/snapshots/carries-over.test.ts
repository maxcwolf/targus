import { describe, expect, it } from 'vitest';

import type { Snapshot } from '../contracts/snapshot.ts';
import { carriesOver } from './carries-over.ts';

const undecided = { skipReason: null } as const;
const approved = { state: 'changed', review: 'approved' } as const;

describe('carriesOver', () => {
  it.each<[string, Pick<Snapshot, 'state' | 'review' | 'skipReason'>, boolean]>([
    ['unchanged', { state: 'unchanged', review: 'approved', ...undecided }, true],
    ['approved change', { state: 'changed', review: 'approved', ...undecided }, true],
    ['approved new story', { state: 'new', review: 'approved', ...undecided }, true],
    ['pending change', { state: 'changed', review: 'pending', ...undecided }, false],
    ['denied new story', { state: 'new', review: 'denied', ...undecided }, false],
    ['unstable', { state: 'unstable', review: 'approved', ...undecided }, false],
    ['error', { state: 'error', review: 'pending', ...undecided }, false],
    ['removed', { state: 'removed', review: 'approved', ...undecided }, false],
    ['unaffected', { state: 'skipped', review: 'approved', skipReason: 'unaffected' }, true],
    ['filtered', { state: 'skipped', review: 'approved', skipReason: 'filter' }, false],
    ['approved as captured before', { ...approved, skipReason: 'filter' }, false],
    ['skipped by itself', { state: 'skipped', review: 'approved', skipReason: 'parameter' }, false],
  ])('%s', (_name, snapshot, expected) => {
    expect(carriesOver(snapshot)).toBe(expected);
  });
});
