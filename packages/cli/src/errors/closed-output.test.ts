import { Writable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { outliveReader } from './closed-output.ts';

/** An output whose every write fails with `code`, as a pipe does once its reader has gone. */
const failing = (code: string) =>
  new Writable({
    autoDestroy: false,
    write: (_chunk, _encoding, done) => {
      done(Object.assign(new Error(`write ${code}`), { code }));
    },
  });

describe('outliveReader', () => {
  it('lets a command go on when nobody reads its output any more', () => {
    const output = failing('EPIPE');
    outliveReader(output);

    expect(() => {
      output.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
      output.write('a line');
    }).not.toThrow();
  });

  it('hides no other failure', () => {
    const output = failing('ENOSPC');
    outliveReader(output);

    expect(() =>
      output.emit('error', Object.assign(new Error('write ENOSPC'), { code: 'ENOSPC' })),
    ).toThrow('write ENOSPC');
  });
});
