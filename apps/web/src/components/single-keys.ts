const storageKey = 'targus-single-keys';

function stored(): boolean {
  try {
    return localStorage.getItem(storageKey) !== 'off';
  } catch {
    return true;
  }
}

let on = stored();

/**
 * Whether a letter, number or sign alone is a shortcut in this browser. Someone who speaks to the
 * computer, or hits keys by accident, can turn that off (WCAG 2.1.4): `a` approves a baseline.
 */
export function singleKeysOn(): boolean {
  return on;
}

export function setSingleKeys(next: boolean): void {
  on = next;
  try {
    if (next) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, 'off');
  } catch {
    // Storage is blocked: the choice holds until the page is reloaded.
  }
}
