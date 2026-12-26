import { createContext, runInContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { withStorageShim } from '../../src/routes/storage-shim.ts';

// Runs the injected script, which workerd cannot: it evaluates no code from a string.

type StorageName = 'localStorage' | 'sessionStorage';

/** The page's window after the shim ran in it. */
function windowAfterShim(
  window: Partial<Record<StorageName, unknown>>,
): Partial<Record<StorageName, unknown>> {
  const script = /<script>(.*)<\/script>/s.exec(withStorageShim(''))?.[1] ?? '';
  runInContext(script, createContext({ window }));
  return window;
}

/** A window whose storages throw when they are read, as in a sandbox without an origin. */
function sandboxedWindow(): Partial<Record<StorageName, unknown>> {
  const denied = {
    configurable: true,
    get(): never {
      throw new Error('SecurityError');
    },
  };
  return Object.defineProperties({}, { localStorage: denied, sessionStorage: denied });
}

describe('the storage shim', () => {
  it('gives a sandboxed page two storages that behave as the real ones', () => {
    const window = windowAfterShim(sandboxedWindow());
    const { localStorage, sessionStorage } = window as Record<StorageName, Storage>;

    localStorage.setItem('theme', 'dark');
    localStorage.setItem('count', 1 as never);

    expect(localStorage.getItem('theme')).toBe('dark');
    expect(localStorage.getItem('count')).toBe('1');
    expect(localStorage.getItem('none')).toBeNull();
    expect([localStorage.length, localStorage.key(0), localStorage.key(5)]).toEqual([
      2,
      'theme',
      null,
    ]);
    expect(sessionStorage.length).toBe(0);
    localStorage.removeItem('theme');
    expect(localStorage.length).toBe(1);
    localStorage.clear();
    expect(localStorage.length).toBe(0);
  });

  it('leaves a storage that works alone', () => {
    const working = { getItem: () => null };

    const window = windowAfterShim({ localStorage: working, sessionStorage: working });

    expect(window).toEqual({ localStorage: working, sessionStorage: working });
  });
});
