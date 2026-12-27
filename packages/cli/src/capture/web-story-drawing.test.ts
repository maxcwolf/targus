import { describe, expect, it } from 'vitest';

import { evaluate } from './evaluate.fake.ts';
import { inPage } from './in-page.ts';
import { storyArea } from './story-area.ts';
import {
  drawsSomething,
  isHidden,
  locate,
  measureIgnored,
  measureStory,
  scrolledIn,
  type LayoutWindow,
  type PageElement,
  type PageStyle,
} from './web-story-drawing.ts';

interface ElementOptions {
  readonly id?: string;
  readonly tag?: string;
  readonly className?: string;
  /** How high its content is; as high as the element itself if left out. */
  readonly scrollHeight?: number;
  /** It is in a closed `<details>`. */
  readonly folded?: boolean;
  readonly text?: string;
  readonly style?: Partial<PageStyle>;
  /** The `content` of its `::after`. */
  readonly after?: string;
  readonly shadow?: readonly FakeElement[];
  readonly children?: readonly FakeElement[];
}

interface FakeElement extends PageElement {
  readonly style: PageStyle;
  readonly after: string;
}

const plainStyle: PageStyle = {
  display: 'block',
  visibility: 'visible',
  opacity: '1',
  overflow: 'visible',
  overflowY: 'visible',
  position: 'static',
  backgroundColor: 'rgba(0, 0, 0, 0)',
  backgroundImage: 'none',
  boxShadow: 'none',
  borderTopWidth: '0px',
  borderBottomWidth: '0px',
};

/** An element whose box is `[left, top, width, height]` in the viewport. */
function element(
  [left, top, width, height]: readonly [number, number, number, number],
  options: ElementOptions = {},
): FakeElement {
  const children = options.children ?? [];
  const self: FakeElement = {
    id: options.id ?? '',
    tagName: options.tag ?? 'DIV',
    scrollHeight: options.scrollHeight ?? height,
    clientHeight: height,
    classList: { contains: (name) => name === options.className },
    children,
    shadowRoot: options.shadow === undefined ? null : { children: options.shadow },
    childNodes: options.text === undefined ? [] : [{ nodeType: 3, textContent: options.text }],
    contains: (other) => other === self || children.some((child) => child.contains(other)),
    checkVisibility: () => options.folded !== true,
    getBoundingClientRect: () => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
    }),
    style: { ...plainStyle, ...options.style },
    after: options.after ?? 'none',
  };
  return self;
}

const white = { backgroundColor: 'rgb(255, 255, 255)' };
const fixed = { position: 'fixed' } as const;

/** The computed style of an element, or of its `::before` or `::after`. */
function getComputedStyle(item: PageElement, pseudo?: string): PageStyle & { content: string } {
  const { style, after } = item as FakeElement;
  return { ...style, content: pseudo === '::after' ? after : 'none' };
}

function page(body: readonly FakeElement[], scroll = { x: 0, y: 0 }): LayoutWindow {
  const all: FakeElement[] = [];
  const collect = (elements: ArrayLike<PageElement>): void => {
    for (const item of Array.from(elements) as FakeElement[]) {
      all.push(item);
      collect(item.children);
    }
  };
  collect(body);
  return {
    scrollX: scroll.x,
    scrollY: scroll.y,
    innerWidth: 1200,
    innerHeight: 900,
    getComputedStyle,
    document: {
      documentElement: { scrollWidth: 1200, scrollHeight: 3000 },
      body: { children: body },
      querySelector: (selector) => all.find((item) => `#${item.id}` === selector) ?? null,
      querySelectorAll: (selector) =>
        all.filter((item) => selector.split(', ').some((id) => id === `#${item.id}`)),
    },
  };
}

const root = (children: readonly FakeElement[] = []): FakeElement =>
  element([16, 16, 1168, 58], { id: 'root', children });

const measure = (win: LayoutWindow): unknown =>
  storyArea(measureStory(win, isHidden, locate, drawsSomething, scrolledIn, '#root'));

const rootArea = { clip: { x: 16, y: 16, width: 1168, height: 58 }, isViewport: false };
const viewportArea = { clip: { x: 0, y: 0, width: 1200, height: 900 }, isViewport: true };

describe('measureStory and storyArea', () => {
  it('is the root when the story drew only there, in page coordinates', () => {
    expect(measure(page([root()]))).toEqual(rootArea);
    expect(measure(page([element([16, -84, 1168, 58], { id: 'root' })], { x: 0, y: 100 }))).toEqual(
      rootArea,
    );
  });

  it('runs as page text', () => {
    const win = page([root()]);
    expect(
      evaluate(inPage(measureStory, isHidden, locate, drawsSomething, scrolledIn, '#root'), win),
    ).toEqual(measureStory(win, isHidden, locate, drawsSomething, scrolledIn, '#root'));
  });

  it('cuts the box at the edges of the page, to whole pixels', () => {
    const menu = element([-20.5, 16, 100, 5000.4], { style: white });
    expect(measure(page([element([16.2, 16.7, 99.9, 9], { id: 'root' }), menu]))).toEqual({
      clip: { x: 0, y: 16, width: 117, height: 2984 },
      isViewport: false,
    });
  });

  it('is the viewport when the root is missing or has no size', () => {
    expect(measure(page([]))).toEqual(viewportArea);
    expect(measure(page([element([0, 0, 1200, 0], { id: 'root' })]))).toEqual(viewportArea);
  });
});

describe('measureStory, outside of the root', () => {
  it('takes in a menu elsewhere on the page, however deep in wrappers without a size', () => {
    const menu = element([40, 60, 200, 120], { style: white });
    const wrapper = element([0, 0, 1200, 0], { children: [menu] });
    expect(measure(page([root(), wrapper]))).toEqual({
      clip: { x: 16, y: 16, width: 1168, height: 164 },
      isViewport: false,
    });
  });

  it('takes in what a web component draws in its shadow root', () => {
    const menu = element([40, 60, 200, 120], { style: white });
    expect(measure(page([root(), element([0, 0, 1200, 0], { shadow: [menu] })]))).toEqual({
      clip: { x: 16, y: 16, width: 1168, height: 164 },
      isViewport: false,
    });
  });

  it('is the viewport when a dialog has a fixed position, in or outside of the root', () => {
    const dialog = element([400, 200, 300, 200], { style: white });
    const layer = element([0, 0, 1200, 0], { style: fixed, children: [dialog] });
    expect(measure(page([root(), layer]))).toEqual(viewportArea);
    expect(measure(page([root([layer])]))).toEqual(viewportArea);
  });

  it('keeps a root that is taller than the viewport whole under a fixed element', () => {
    const button = element([1100, 800, 60, 60], { style: { ...white, ...fixed } });
    const tall = element([16, 16, 1168, 2000], { id: 'root', children: [button] });
    expect(measure(page([tall]))).toEqual({
      clip: { x: 0, y: 0, width: 1200, height: 2016 },
      isViewport: false,
    });
  });
});

describe('measureStory, in a scroll box', () => {
  /** A list 120 high that holds `items`, and the lower edge of the capture. */
  const bottomWith = (style: Partial<PageStyle>, items: readonly FakeElement[]): number => {
    const list = element([40, 80, 200, 120], {
      style: { ...white, overflow: 'hidden auto', ...style },
      children: items,
    });
    const { clip } = storyArea(
      measureStory(page([root(), list]), isHidden, locate, drawsSomething, scrolledIn, '#root'),
    );
    return clip.y + clip.height;
  };
  const row = (top: number, position: PageStyle['position'] = 'static'): FakeElement =>
    element([40, top, 200, 40], { text: 'row', style: { position } });

  it('counts only what the box shows', () => {
    expect(bottomWith({}, [row(80), row(180), row(1000)])).toBe(200);
    const nested = element([40, 180, 200, 900], { children: [row(180), row(1000)] });
    expect(bottomWith({}, [nested])).toBe(200);
  });

  it('counts an absolute element that the box does not cut off', () => {
    expect(bottomWith({}, [row(400, 'absolute')])).toBe(440);
    expect(bottomWith({ position: 'relative' }, [row(400, 'absolute')])).toBe(200);
  });

  it('sees nothing in a closed one', () => {
    const closed = element([0, 500, 1200, 0], {
      style: { overflow: 'clip' },
      children: [row(500)],
    });
    expect(measure(page([root(), closed]))).toEqual(rootArea);
  });
});

describe('measureStory, what a story scrolls', () => {
  const list = (
    scrollHeight: number,
    { tag = 'DIV', top = 80, ...style }: Partial<PageStyle> & { tag?: string; top?: number } = {},
  ): FakeElement =>
    element([40, top, 200, 120], { tag, scrollHeight, style: { overflowY: 'auto', ...style } });
  const scrolled = (...children: readonly FakeElement[]): number =>
    measureStory(page([root(children)]), isHidden, locate, drawsSomething, scrolledIn, '#root')
      .scrolled;

  it('is the most that is out of sight in one element', () => {
    expect(scrolled(list(120), list(420), list(200, { overflowY: 'scroll' }))).toBe(300);
    expect(scrolled(element([0, 0, 9, 9], { shadow: [list(420)] }))).toBe(300);
  });

  it.each([
    ['cut off on purpose', list(420, { overflowY: 'hidden' })],
    ['in a hidden part', list(420, { display: 'none' })],
    ['off the page', list(420, { top: -500 })],
    [
      'folded away',
      element([0, 0, 9, 9], { folded: true, scrollHeight: 99, style: { overflowY: 'auto' } }),
    ],
    ['typed into a field', list(420, { tag: 'TEXTAREA' })],
  ])('is not what is %s', (_name, item) => {
    expect(scrolled(item)).toBe(0);
  });
});

describe('measureStory, what it leaves out', () => {
  const dialogStyle = { ...white, ...fixed };

  it.each([
    ['an empty layer over the page', element([0, 0, 1200, 900], { style: fixed })],
    ['a hidden dialog', element([9, 9, 99, 99], { style: { ...dialogStyle, display: 'none' } })],
    ['an invisible one', element([9, 9, 99, 99], { style: { ...dialogStyle, opacity: '0' } })],
    [
      'a collapsed one',
      element([9, 9, 99, 99], { style: { ...dialogStyle, visibility: 'hidden' } }),
    ],
    ['a drawer off the right edge', element([1200, 0, 300, 900], { style: dialogStyle })],
    ['a drawer below the page', element([0, 900, 300, 300], { style: dialogStyle })],
    ['a menu off the left edge', element([-9999, 0, 300, 300], { style: white })],
    [
      'Storybook’s highlights',
      element([0, 0, 900, 900], { id: 'storybook-highlights-root', style: white }),
    ],
    ['Storybook’s wrappers', element([0, 0, 900, 900], { className: 'sb-wrapper', style: white })],
    [
      'text for screen readers',
      element([0, 500, 1, 1], {
        style: { overflow: 'hidden', position: 'absolute' },
        children: [element([0, 500, 80, 20], { text: 'loaded' })],
      }),
    ],
  ])('leaves out %s', (_name, outside) => {
    expect(measure(page([root(), outside]))).toEqual(rootArea);
  });
});

describe('drawsSomething', () => {
  const draws = (options: ElementOptions): boolean => {
    const item = element([0, 0, 10, 10], options);
    return drawsSomething({ getComputedStyle }, item, item.style);
  };

  it.each<[string, ElementOptions]>([
    ['text', { text: 'hi' }],
    ['text from its style', { after: '"Copied"' }],
    ['a picture', { tag: 'svg' }],
    ['a control', { tag: 'INPUT' }],
    ['black', { style: { backgroundColor: 'rgb(0, 0, 0)' } }],
    ['a dimmed backdrop', { style: { backgroundColor: 'rgba(0, 0, 0, 0.5)' } }],
    ['a gradient', { style: { backgroundImage: 'linear-gradient(red, blue)' } }],
    ['a shadow', { style: { boxShadow: 'rgb(0, 0, 0) 0px 0px 4px' } }],
    ['a border', { style: { borderTopWidth: '1px' } }],
    ['a border below', { style: { borderBottomWidth: '1px' } }],
  ])('sees %s', (_name, options) => {
    expect(draws(options)).toBe(true);
  });

  it.each<[string, ElementOptions]>([
    ['a bare container', {}],
    ['a clearfix', { after: '""' }],
    ['white space', { text: ' \n ' }],
    ['the keyword transparent', { style: { backgroundColor: 'transparent' } }],
    ['a clear colour in a wide space', { style: { backgroundColor: 'color(srgb 0 0 0 / 0)' } }],
  ])('sees nothing in %s', (_name, options) => {
    expect(draws(options)).toBe(false);
  });
});

describe('measureIgnored', () => {
  it('answers the boxes of all matches in page coordinates', () => {
    const win = page(
      [root(), element([5, 6, 7, 8], { id: 'clock' }), element([1, 1, 1, 1], { id: 'x' })],
      { x: 0, y: 100 },
    );
    expect(evaluate(inPage(measureIgnored, ['#clock', '#none']), win)).toEqual([
      { x: 5, y: 106, width: 7, height: 8 },
    ]);
  });
});
