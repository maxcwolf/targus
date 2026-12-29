import { useSyncExternalStore } from 'react';

// Text that was typed and not sent yet. It is kept for as long as the tab is, so that neither moving on
// to another story nor signing in again loses it.

const prefix = 'targus-draft:';
/** The drafts of a browser that blocks storage, which hold until the page is reloaded. */
const unstored = new Map<string, string>();
const listeners = new Set<() => void>();
/** Goes up with every change of any draft. */
let version = 0;

const changed = (): void => {
  version += 1;
  for (const listener of listeners) listener();
};

/** What was typed under `key`; null when there is no draft. */
export function readDraft(key: string): string | null {
  const draft = unstored.get(key);
  if (draft !== undefined) return draft;
  try {
    return sessionStorage.getItem(prefix + key);
  } catch {
    return null;
  }
}

/** Whether something that could be sent was typed under `key`. */
export function hasDraft(key: string): boolean {
  return (readDraft(key) ?? '').trim() !== '';
}

/** Keeps `text` as the draft of `key`; null drops it. */
export function writeDraft(key: string, text: string | null): void {
  unstored.delete(key);
  try {
    if (text === null) sessionStorage.removeItem(prefix + key);
    else sessionStorage.setItem(prefix + key, text);
  } catch {
    if (text !== null) unstored.set(key, text);
  }
  changed();
}

/** Drops every draft: they belong to whoever signs out. */
export function forgetDrafts(): void {
  unstored.clear();
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage is blocked, so there is nothing in it.
  }
  changed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The draft of `key`, as it changes. */
export function useDraft(key: string): string | null {
  return useSyncExternalStore(subscribe, () => readDraft(key));
}

/** Draws the component again with every change of a draft, for one that reads several. */
export function useDrafts(): void {
  useSyncExternalStore(subscribe, () => version);
}
