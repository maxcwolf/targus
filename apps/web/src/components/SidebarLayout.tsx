import { type ReactElement, type ReactNode, useState } from 'react';

import { useIsCrowded, useIsNarrow } from './breakpoints.ts';
import { Button } from './Button.tsx';
import { Drawer } from './Dialog.tsx';
import { ListIcon } from './icons.tsx';
import './SidebarLayout.css';

export interface SidebarLayoutProps {
  /** Names the drawer and the button that opens it: "Stories". */
  readonly label: string;
  readonly sidebar: ReactNode;
  /** The page has a panel to its right: there is room for the sidebar too only on a wide window. */
  readonly hasPanel?: boolean;
  /** The page beside the sidebar. It has to place `toggle`, which only small screens show. */
  readonly children: (toggle: ReactElement) => ReactNode;
}

/**
 * A page with a list to its left. Where there is no room for it the list is a drawer instead, which
 * closes once one of its links has been followed.
 */
export function SidebarLayout(props: SidebarLayoutProps): ReactElement {
  const { label, sidebar, hasPanel = false, children } = props;
  const [open, setOpen] = useState(false);
  // Not only out of sight: a long list would be drawn again with every change of the page.
  const isNarrow = useIsNarrow();
  const isCrowded = useIsCrowded();
  const isDrawer = isNarrow || (hasPanel && isCrowded);
  const toggle = (
    <Button
      size="small"
      className="sidebar-toggle"
      aria-haspopup="dialog"
      // A page may show the icon alone.
      aria-label={label}
      onClick={() => {
        setOpen(true);
      }}
    >
      <ListIcon /> <span>{label}</span>
    </Button>
  );
  return (
    <div className={isDrawer ? 'sidebar-layout without-sidebar' : 'sidebar-layout'}>
      {isDrawer ? null : sidebar}
      {children(toggle)}
      {open ? (
        <Drawer
          title={label}
          onClose={() => {
            setOpen(false);
          }}
        >
          <div
            className="sidebar-drawer"
            onClick={(event) => {
              if (event.target instanceof Element && event.target.closest('a')) setOpen(false);
            }}
          >
            {sidebar}
          </div>
        </Drawer>
      ) : null}
    </div>
  );
}
