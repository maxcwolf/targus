/** What `matchMedia` answers in a test: it matches or not, and never changes. */
export function mediaQuery(media: string, matches: boolean): MediaQueryList {
  const query = new EventTarget();
  return Object.assign(query, { media, matches }) as MediaQueryList;
}
