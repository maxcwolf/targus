/** Evaluate an `inPage` expression the way the browser would, with `win` as `window`. */
export function evaluate(expression: string, win: unknown): unknown {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the page runs the same text
  const page = new Function('window', `return ${expression}`) as (window: unknown) => unknown;
  return page(win);
}
