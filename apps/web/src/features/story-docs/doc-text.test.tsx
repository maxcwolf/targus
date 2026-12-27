import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DocText } from './DocText.tsx';

const html = (text: string): string => render(<DocText text={text} />).container.innerHTML;

describe('DocText', () => {
  it('shows bold text, code and links to the web', () => {
    expect(html('A **very `loud`** one, see [the guide](https://example.org/a).')).toBe(
      '<p>A <strong>very <code>loud</code></strong> one, see <a href="https://example.org/a" ' +
        'target="_blank" rel="noopener noreferrer nofollow">the guide</a>.</p>',
    );
  });

  it('shows lists, which a blank line or a long item does not break', () => {
    expect(html('Use it for:\n- saving\n  a form\n\n* leaving\n1. first\n2) second')).toBe(
      '<p>Use it for:</p><ul><li>saving\na form</li><li>leaving</li></ul>' +
        '<ol><li>first</li><li>second</li></ol>',
    );
  });

  it('shows fenced code as it was written, also when its end was cut off', () => {
    expect(html('## Usage\n```tsx\n<Button>\n\n  - **a**\n```\nThen')).toBe(
      '<p><strong>Usage</strong></p><pre>&lt;Button&gt;\n\n  - **a**</pre><p>Then</p>',
    );
    expect(html('~~~\nconst a = 1;')).toBe('<pre>const a = 1;</pre>');
  });

  it('makes no link of any other address, and no element of HTML', () => {
    const text = '[x](javascript:alert(1)) <img src="x"> 2 * 3 * 4 -5';
    const { container } = render(<DocText text={text} />);
    expect(container.textContent).toBe(text);
    expect(container.querySelectorAll('a, img')).toHaveLength(0);
  });
});
