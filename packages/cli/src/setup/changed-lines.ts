/**
 * The lines that differ between two texts, as `- old` and `+ new`, in order. Not always the
 * shortest list, but always a true one, and the shortest for a few lines added or replaced.
 */
export function changedLines(before: string, after: string): string[] {
  const lines: string[] = [];
  const added = after.split('\n');
  let next = 0;
  for (const line of before.split('\n')) {
    const found = added.indexOf(line, next);
    if (found === -1) {
      lines.push(`- ${line}`);
      continue;
    }
    lines.push(...added.slice(next, found).map((text) => `+ ${text}`));
    next = found + 1;
  }
  return [...lines, ...added.slice(next).map((text) => `+ ${text}`)];
}
