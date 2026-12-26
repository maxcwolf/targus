/** Whether the window is a phone's: the `phone` breakpoint of styles/tokens.css. */
export function isPhone(): boolean {
  return globalThis.matchMedia('(width < 640px)').matches;
}
