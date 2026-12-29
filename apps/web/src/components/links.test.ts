import { describe, expect, it } from 'vitest';

import { splitLinks } from './links.ts';

/** The addresses found in `text`, as `[what it says, where it leads]`. */
const links = (text: string) =>
  splitLinks(text).flatMap((part) => (part.href === null ? [] : [[part.text, part.href]]));

const same = (url: string) => [[url, url]];

describe('splitLinks', () => {
  it('keeps every character of the text, with the addresses apart', () => {
    const text = 'See https://a.test/x, or\nhttp://b.test/ <b>now</b>';

    expect(splitLinks(text)).toEqual([
      { text: 'See ', href: null },
      { text: 'https://a.test/x', href: 'https://a.test/x' },
      { text: ', or\n', href: null },
      { text: 'http://b.test/', href: 'http://b.test/' },
      { text: ' <b>now</b>', href: null },
    ]);
    expect(splitLinks('nothing here')).toEqual([{ text: 'nothing here', href: null }]);
  });

  it('leaves the punctuation around an address out of it', () => {
    expect(links('(https://a.test/b).')).toEqual(same('https://a.test/b'));
    expect(links('"https://a.test/b"!')).toEqual(same('https://a.test/b'));
    expect(links('https://a.test/Fit_(typography)?')).toEqual(
      same('https://a.test/Fit_(typography)'),
    );
    expect(links('https://a.test/?q=1&r=2#top;')).toEqual(same('https://a.test/?q=1&r=2#top'));
  });

  it('links to the web only', () => {
    for (const text of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      '//a.test',
      'https://',
      'http://a b',
      'https://[bad',
    ]) {
      expect(links(text).map(([, href]) => href)).toEqual(
        text === 'http://a b' ? ['http://a/'] : [],
      );
    }
    expect(links('javascript:https://a.test/')).toEqual(same('https://a.test/'));
  });

  it('is not misled about where an address leads', () => {
    expect(links('https://github.com@evil.test/x')).toEqual([]);
    // What turns the direction of the text, or is not seen, ends the address.
    expect(links('https://a.test/\u202Emoc.live')).toEqual(same('https://a.test/'));
    expect(links('https://a.test/\u200Bb')).toEqual(same('https://a.test/'));
  });

  it('takes no time over a text made to be slow', () => {
    const text = `https://a.test/${')'.repeat(4000)}`;

    expect(splitLinks(text)[0]).toEqual({ text: 'https://a.test/', href: 'https://a.test/' });
  });
});
