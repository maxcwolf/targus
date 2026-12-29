/**
 * Functions that run inside the browser page of a web capture and measure what a story drew
 * (ADR 0054). `inPage` sends each one to the page, so each is self-contained; the unit tests call
 * them in Node with a fake window.
 */

/** A rectangle in page coordinates (scroll included), in CSS pixels. */
export interface PageBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface PageRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface PageElement {
  readonly id: string;
  readonly tagName: string;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly classList: { contains(name: string): boolean };
  readonly children: ArrayLike<PageElement>;
  readonly shadowRoot: { readonly children: ArrayLike<PageElement> } | null;
  readonly childNodes: ArrayLike<{
    readonly nodeType: number;
    readonly textContent: string | null;
  }>;
  contains(other: PageElement | null): boolean;
  /** False in a closed `<details>`, whose content has a size all the same. */
  checkVisibility(): boolean;
  getBoundingClientRect(): PageRect;
}

/** The computed styles that decide whether an element is seen. */
export type PageStyle = Readonly<
  Record<
    | 'display'
    | 'visibility'
    | 'opacity'
    | 'overflow'
    | 'overflowY'
    | 'backgroundColor'
    | 'backgroundImage'
    | 'boxShadow'
    | 'borderTopWidth'
    | 'borderBottomWidth',
    string
  >
> & { readonly position: 'static' | 'relative' | 'sticky' | 'absolute' | 'fixed' };

export interface LayoutWindow {
  readonly scrollX: number;
  readonly scrollY: number;
  readonly innerWidth: number;
  readonly innerHeight: number;
  getComputedStyle(element: PageElement): PageStyle;
  getComputedStyle(
    element: PageElement,
    pseudo: '::before' | '::after',
  ): { readonly content: string };
  readonly document: {
    readonly documentElement: { readonly scrollWidth: number; readonly scrollHeight: number };
    readonly body: { readonly children: ArrayLike<PageElement> };
    querySelector(selector: string): PageElement | null;
    querySelectorAll(selector: string): ArrayLike<PageElement>;
  };
}

/**
 * Whether an element draws anything of its own: text, which its style may add, a picture, a
 * control, a background, a border or a shadow. A container that only positions others, such as an
 * empty toast area over the whole page, does not.
 */
export function drawsSomething(
  win: Pick<LayoutWindow, 'getComputedStyle'>,
  element: PageElement,
  style: PageStyle,
): boolean {
  if (style.visibility !== 'visible') return false;
  const drawn = ['img', 'svg', 'canvas', 'video', 'iframe', 'input', 'textarea', 'select'];
  if (drawn.includes(element.tagName.toLowerCase())) return true;
  if (style.backgroundImage !== 'none' || style.boxShadow !== 'none') return true;
  const seeThrough = /^transparent$|^rgba\(.*, 0\)$|\/ 0\)$/;
  if (!seeThrough.test(style.backgroundColor)) return true;
  if (style.borderTopWidth !== '0px' || style.borderBottomWidth !== '0px') return true;
  const hasText = Array.from(element.childNodes).some(
    (node) => node.nodeType === 3 && (node.textContent ?? '').trim() !== '',
  );
  if (hasText) return true;
  return (['::before', '::after'] as const).some(
    (pseudo) => !['none', 'normal', '""'].includes(win.getComputedStyle(element, pseudo).content),
  );
}

/** Whether neither an element nor anything in it can be seen. */
export function isHidden(element: PageElement, style: PageStyle): boolean {
  const { width, height } = element.getBoundingClientRect();
  // Text for screen readers only is kept in a clipped box of a pixel or less.
  const isClipped = style.overflow !== 'visible' && (width <= 1 || height <= 1);
  return style.display === 'none' || style.opacity === '0' || isClipped;
}

/**
 * How much of its content an element scrolls, in CSS pixels. A text field does so with what was
 * typed into it, which says nothing about the layout of the story.
 */
export function scrolledIn(element: PageElement, { overflowY }: PageStyle): number {
  const scrolls = ['auto', 'scroll'].includes(overflowY) && element.tagName !== 'TEXTAREA';
  return scrolls && element.checkVisibility() ? element.scrollHeight - element.clientHeight : 0;
}

/** The edges of a part of the page, measured from the top left corner of the viewport. */
type PageEdges = Pick<PageRect, 'left' | 'top' | 'right' | 'bottom'>;

/** What cuts off the elements in some place of the page. */
export interface Surroundings {
  /** The scroll boxes around the place, or the edges of the page. */
  readonly flow: PageEdges;
  /** The same for an element with an absolute position: only positioned boxes cut it off. */
  readonly positioned: PageEdges;
  readonly viewport: PageEdges;
  /** The place moves with the viewport: it is in an element with a fixed position. */
  readonly isFixed: boolean;
}

/** The part of an element that its surroundings leave to be seen, and those of its children. */
export function locate(
  element: PageElement,
  { position, overflow }: PageStyle,
  around: Surroundings,
): { readonly part: PageEdges; readonly inside: Surroundings } {
  const clip = {
    static: around.flow,
    relative: around.flow,
    sticky: around.flow,
    absolute: around.positioned,
    fixed: around.viewport,
  }[position];
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const part = {
    left: Math.max(left, clip.left),
    top: Math.max(top, clip.top),
    right: Math.min(right, clip.right),
    bottom: Math.min(bottom, clip.bottom),
  };
  const flow = overflow === 'visible' ? clip : part;
  const inside = {
    flow,
    positioned: position === 'static' ? around.positioned : flow,
    viewport: around.viewport,
    isFixed: around.isFixed || position === 'fixed',
  };
  return { part, inside };
}

/** What a story drew, in page coordinates. */
export interface StoryDrawing {
  /** The story's root element; null when there is none, or it has no size. */
  readonly root: PageBox | null;
  /** What it drew elsewhere: dialogs, menus and tooltips are often put in `document.body`. */
  readonly outside: readonly PageBox[];
  /** Something, in the root or elsewhere, has a fixed position. */
  readonly hasFixed: boolean;
  /** The part of the page the viewport shows. */
  readonly viewport: PageBox;
  readonly page: { readonly width: number; readonly height: number };
  /** The most that an element on show scrolls, so that a picture shows only some of it. */
  readonly scrolled: number;
}

/**
 * Measure the story's root, and everything the story drew outside of it (a portal). Of an element
 * in a scroll box only what the box shows counts, and of one with a fixed position only what is in
 * the viewport: a closed drawer often waits just outside of it.
 */
export function measureStory(
  win: LayoutWindow,
  hides: typeof isHidden,
  place: typeof locate,
  draws: typeof drawsSomething,
  scrolls: typeof scrolledIn,
  rootSelector: string,
): StoryDrawing {
  const { scrollX, scrollY, innerWidth, innerHeight } = win;
  const { body, documentElement } = win.document;
  const root = win.document.querySelector(rootSelector);
  const outside: PageBox[] = [];
  const seen = { hasFixed: false, scrolled: 0 };
  const toBox = ({ left, top, right, bottom }: PageEdges): PageBox | null => {
    const box = { x: left + scrollX, y: top + scrollY, width: right - left, height: bottom - top };
    return box.width >= 1 && box.height >= 1 ? box : null;
  };
  const visit = (element: PageElement, inRoot: boolean, around: Surroundings): void => {
    const style = win.getComputedStyle(element);
    if (hides(element, style)) return;
    const { part, inside } = place(element, style, around);
    const box = toBox(part);
    if (box !== null) seen.scrolled = Math.max(seen.scrolled, scrolls(element, style));
    if (box !== null && draws(win, element, style)) {
      seen.hasFixed ||= inside.isFixed;
      if (!inRoot) outside.push(box);
    }
    const inShadow = Array.from(element.shadowRoot?.children ?? []);
    for (const child of [...inShadow, ...Array.from(element.children)]) {
      visit(child, inRoot, inside);
    }
  };
  const page = { left: -scrollX, top: -scrollY, right: Infinity, bottom: Infinity };
  const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (const element of Array.from(body.children)) {
    const inRoot = element.contains(root);
    const isStorybooks =
      element.id.startsWith('storybook-') || element.classList.contains('sb-wrapper');
    if (inRoot || !isStorybooks) {
      visit(element, inRoot, { flow: page, positioned: page, viewport, isFixed: false });
    }
  }
  return {
    root: root === null ? null : toBox(root.getBoundingClientRect()),
    outside,
    ...seen,
    viewport: { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight },
    page: { width: documentElement.scrollWidth, height: documentElement.scrollHeight },
  };
}

/** The boxes of the elements `selectors` match, whose area is not compared. */
export function measureIgnored(win: LayoutWindow, selectors: readonly string[]): PageBox[] {
  return Array.from(win.document.querySelectorAll(selectors.join(', ')), (element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.left + win.scrollX,
      y: rect.top + win.scrollY,
      width: rect.width,
      height: rect.height,
    };
  });
}
