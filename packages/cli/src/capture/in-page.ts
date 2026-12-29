/**
 * The expression that calls `fn` in a browser page with `window` and `args`. The function travels
 * as source text, so it must be self-contained: no imports, and no references to anything outside
 * its own body. A helper it needs is passed as an argument, which also travels as source text;
 * every other argument travels as JSON.
 */
export function inPage(fn: (win: never, ...args: never[]) => unknown, ...args: unknown[]): string {
  const rest = args.map((arg) =>
    typeof arg === 'function' ? `, (${String(arg)})` : `, ${JSON.stringify(arg)}`,
  );
  return `(${fn.toString()})(window${rest.join('')})`;
}
