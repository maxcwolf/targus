import type { Writable } from 'node:stream';

/**
 * Go on when whoever read the output has gone, as with `targus run | head`. Node would end the process
 * with a stack trace in the middle of a capture, and nothing would be put back or finished.
 */
export function outliveReader(output: Pick<Writable, 'on'>): void {
  output.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') throw error;
  });
}
