import { useEffect } from 'react';

import { singleKeysOn } from './single-keys.ts';

/** Handlers by `KeyboardEvent.key`, e.g. `{ j: next, ArrowRight: next, Escape: back }`. */
export type Hotkeys = Readonly<Record<string, () => void>>;

/** The keys that move a focused `<input type="range">` or scroll a zoomed capture. */
const movingKeys: ReadonlySet<string> = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/** `isContentEditable`, plus the attribute itself for DOMs that lack the property (jsdom). */
function isEditable(target: HTMLElement): boolean {
  if (target.isContentEditable) return true;
  const host = target.closest('[contenteditable]');
  return host !== null && host.getAttribute('contenteditable') !== 'false';
}

/**
 * Whether the focused control should get this key instead of the shortcuts. Text fields, selects
 * and editable regions keep every key. A range input and a zoomed capture (`.frame`) keep only the
 * keys that move them, so either still answers to the arrows while j/k, a/d and the rest work.
 */
function belongsToControl(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (isEditable(target)) return true;
  if (target.classList.contains('frame')) return movingKeys.has(key);
  if (target instanceof HTMLInputElement && target.type === 'range') return movingKeys.has(key);
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Whether a letter typed now is text or answers a dialog, and so is no shortcut of the page. */
export function isTyping(): boolean {
  return (
    document.querySelector('dialog[open]') !== null || belongsToControl(document.activeElement, 'a')
  );
}

/** The shortcut an event is for, if any. With Caps Lock on, the letter keys send `A` for `a`. */
function shortcutOf({ key, shiftKey }: KeyboardEvent, keys: Hotkeys): string | undefined {
  if (key.length === 1 && !singleKeysOn()) return undefined;
  return [key, shiftKey ? key : key.toLowerCase()].find((name) => name in keys);
}

const noKeys: readonly string[] = [];

/**
 * Single-key shortcuts on the window. Ignored when the focused control owns the key (see
 * `belongsToControl`), when a modifier is held (so browser shortcuts keep working), and while a
 * dialog covers the page. Arrows and Escape work even with single-key shortcuts turned off.
 *
 * A held key repeats its keydown. The keys in `noRepeat` act once per press and ignore the
 * repeats (still claiming them), so holding `a` approves one snapshot, not each one that
 * auto-advance brings up. The other keys keep repeating: holding `j` walks the list.
 */
export function useHotkeys(keys: Hotkeys, noRepeat: readonly string[] = noKeys): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      if (belongsToControl(event.target, event.key)) return;
      const key = shortcutOf(event, keys);
      if (key === undefined) return;
      event.preventDefault();
      if (event.repeat && noRepeat.includes(key)) return;
      keys[key]?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [keys, noRepeat]);
}
