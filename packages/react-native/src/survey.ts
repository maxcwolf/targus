import { boxOf, identityOf, styleOf, type Box } from './native-view.ts';
import { read } from './native-module.ts';
import { propsOf, viewName, viewsIn, type TreeNode } from './story-tree.ts';

/** Where content has to end to be seen, and what of a view's children counts. */
interface Inside {
  readonly top: number;
  readonly bottom: number;
  readonly inModal: boolean;
  /** The rest is cut off by design, or scrolls: only the lists in it matter. */
  readonly onlyLists: boolean;
  /** The view it is in; null for what scrolls, where nothing waits off the screen. */
  readonly parent: Box | null;
}

/** Less than a point is a rounding of the layout. */
const rounding = 1;

/** Whether nothing of a view, or only an edge, is between two others. */
const isPast = ({ top, bottom }: Box, edges: Pick<Box, 'top' | 'bottom'>): boolean =>
  top >= edges.bottom - rounding || bottom <= edges.top + rounding;

/** How far a view's own `transform` moves it down. */
function shiftOf(view: TreeNode): number {
  const transform = styleOf(view, 'transform');
  const moves = Array.isArray(transform)
    ? transform.map((part: unknown) => read(part, 'translateY'))
    : [];
  return moves.reduce<number>((sum, move) => sum + (typeof move === 'number' ? move : 0), 0);
}

/** Goes through the native views of a story and adds up what cannot be seen (ADR 0071). */
export class Survey {
  readonly lists: { content: number; shown: number; modal: boolean }[] = [];
  below = 0;
  above = 0;
  modal: number | null = null;
  /** The views that wait above or below the screen until something moves them in. */
  readonly waiting: TreeNode[] = [];

  /** `closed` are the views that were found waiting, for a story that is higher now. */
  constructor(
    private readonly container: Box,
    private readonly closed: ReadonlySet<unknown> | null,
  ) {}

  /** Look at everything in Storybook's container, which cuts off what is past its edges. */
  look(container: TreeNode): void {
    const parent = boxOf(container);
    const { top, bottom } = parent;
    this.children(container, { top, bottom, inModal: false, onlyLists: false, parent });
  }

  private children(node: TreeNode, inside: Inside): void {
    for (const view of viewsIn(node)) this.visit(view, inside);
  }

  private visit(node: TreeNode, inside: Inside): void {
    const name = viewName(node) ?? '';
    const box = boxOf(node);
    if (this.isBeside(box) || this.isClosed(node, box, inside)) return;
    if (name.includes('Modal')) {
      this.modal ??= 0;
      const { top, bottom } = box;
      this.children(node, { top, bottom, inModal: true, onlyLists: false, parent: null });
    } else if (name.endsWith('ScrollView')) {
      this.visitScrollView(node, name, box, inside);
    } else {
      this.visitView(node, box, inside);
    }
  }

  /** Whether a view waits left or right of the screen, as a closed drawer or the next page does. */
  private isBeside({ width, left, right }: Box): boolean {
    return width > 0 && (left >= this.container.right || right <= this.container.left);
  }

  /** Whether a view waits above or below the screen, as a closed sheet or a toast does. */
  private isClosed(node: TreeNode, box: Box, inside: Inside): boolean {
    if (this.closed !== null) return this.closed.has(identityOf(node));
    if (!this.waits(node, box, inside)) return false;
    this.waiting.push(node);
    return true;
  }

  /**
   * It is wholly off the screen, and not because the page is long: its own transform took it there,
   * or it is absolute and past the end of a view that is on the screen itself.
   */
  private waits(node: TreeNode, box: Box, inside: Inside): boolean {
    const { parent } = inside;
    if (parent === null || box.height === 0 || !isPast(box, inside)) return false;
    const shift = shiftOf(node);
    const unmoved = { ...box, top: box.top - shift, bottom: box.bottom - shift };
    if (shift !== 0 && !isPast(unmoved, inside)) return true;
    const isAbsolute = styleOf(node, 'position') === 'absolute';
    return isAbsolute && !isPast(parent, inside) && isPast(box, parent);
  }

  private visitView(node: TreeNode, box: Box, inside: Inside): void {
    const isCut = styleOf(node, 'overflow') === 'hidden';
    // A collapsed part of an accordion.
    if (isCut && box.height === 0) return;
    const isAbsolute = styleOf(node, 'position') === 'absolute';
    if (!isAbsolute) this.count(box, inside);
    this.children(node, {
      ...inside,
      // What bleeds off the screen is decoration, but what it holds may be the story.
      ...(isAbsolute
        ? { top: Math.min(inside.top, box.top), bottom: Math.max(inside.bottom, box.bottom) }
        : {}),
      onlyLists: inside.onlyLists || isCut,
      parent: inside.parent === null ? null : box,
    });
  }

  private visitScrollView(node: TreeNode, name: string, box: Box, inside: Inside): void {
    this.count(box, inside);
    const isHorizontal =
      read(propsOf(node), 'horizontal') === true || name.includes('HorizontalScrollView');
    // A refresh control comes before the content.
    const content = viewsIn(node).at(-1);
    if (!isHorizontal && content !== undefined) {
      this.lists.push({
        content: contentOf(node, box, boxOf(content)),
        shown: box.height,
        modal: inside.inModal,
      });
    }
    this.children(node, { ...inside, onlyLists: true, parent: null });
  }

  /** How far a view goes past the edges. */
  private count(box: Box, { top, bottom, inModal, onlyLists }: Inside): void {
    if (onlyLists || box.height === 0) return;
    if (inModal) {
      this.modal = Math.max(this.modal ?? 0, box.bottom - bottom);
      return;
    }
    this.below = Math.max(this.below, box.bottom - bottom);
    this.above = Math.max(this.above, top - box.top);
  }
}

/**
 * How high a scroll view has to be to show all it has: its content, and its insets. The upper one is
 * where the content starts, since iOS adds the status bar to it by itself.
 */
function contentOf(node: TreeNode, box: Box, content: Box): number {
  const lower = read(read(propsOf(node), 'contentInset'), 'bottom');
  const upper = Math.max(0, content.top - box.top);
  return upper + content.height + Math.max(0, typeof lower === 'number' ? lower : 0);
}
