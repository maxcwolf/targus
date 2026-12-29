import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { forgetDrafts, readDraft, useDraft, writeDraft } from './drafts.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('drafts', () => {
  it('are kept for the tab until they are dropped', () => {
    sessionStorage.setItem('other', 'kept');
    writeDraft('a', 'One');
    writeDraft('b', '');
    expect([readDraft('a'), readDraft('b'), readDraft('c')]).toEqual(['One', '', null]);
    expect(sessionStorage.getItem('targus-draft:a')).toBe('One');

    writeDraft('a', null);
    expect(readDraft('a')).toBeNull();

    forgetDrafts();
    expect(readDraft('b')).toBeNull();
    expect(sessionStorage.getItem('other')).toBe('kept');
  });

  it('show wherever they are read', () => {
    const { result } = renderHook(() => useDraft('a'));
    expect(result.current).toBeNull();

    act(() => {
      writeDraft('a', 'Typed');
    });

    expect(result.current).toBe('Typed');
  });

  it('hold until the page is reloaded where storage is blocked', () => {
    const blocked = (): never => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);

    writeDraft('a', 'Typed');
    expect([readDraft('a'), readDraft('b')]).toEqual(['Typed', null]);
    writeDraft('a', null);
    expect(readDraft('a')).toBeNull();
    writeDraft('a', 'Again');
    forgetDrafts();
    expect(readDraft('a')).toBeNull();
  });
});
