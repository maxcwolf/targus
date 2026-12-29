/** How an error of a play function starts, on a device as on the web (ADR 0047). */
export const playError = 'play function:';

/** The error of a story whose play function was still running when its time was up. */
export const unfinishedPlay = (timeoutMs: number): string =>
  `${playError} it did not finish within ${timeoutMs} ms`;
