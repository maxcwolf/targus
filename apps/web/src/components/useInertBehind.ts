import { type RefObject, useEffect } from 'react';

/**
 * While `active`, `front` covers the whole window: nothing behind it can be reached with the
 * keyboard or by a screen reader. It is for what cannot be a modal dialog, such as an iframe that
 * has to go on running: moving one to another place in the page loads it again.
 */
export function useInertBehind(front: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    const covered: Element[] = [];
    let node: Element | null = front.current;
    while (node?.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || sibling.hasAttribute('inert')) continue;
        sibling.setAttribute('inert', '');
        covered.push(sibling);
      }
      node = node.parentElement;
    }
    return () => {
      for (const element of covered) element.removeAttribute('inert');
    };
  }, [front, active]);
}
