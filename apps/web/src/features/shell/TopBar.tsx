import { Link } from '@tanstack/react-router';
import type { ProjectSummary, ReviewerUser } from '@targus/core/browser';
import { type ReactElement, useMemo, useState } from 'react';

import { Kbd } from '../../components/Kbd.tsx';
import { MenuChoice, MenuItem } from '../../components/Menu.tsx';
import { UserMenu } from '../auth/index.ts';
import { useHotkeys } from '../../components/useHotkeys.ts';
import { ShortcutsDialog } from './ShortcutsDialog.tsx';
import { type Theme, useTheme } from './theme.ts';
import './shell.css';

const themes: readonly { readonly id: Theme; readonly label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

/** The reviewer's menu: the theme, the keyboard shortcuts (also on `?`) and signing out. */
function AccountMenu({ user }: { readonly user: ReviewerUser }): ReactElement {
  const [theme, setTheme] = useTheme();
  const [shortcuts, setShortcuts] = useState(false);
  const hotkeys = useMemo(
    () => ({
      '?': () => {
        setShortcuts(true);
      },
    }),
    [],
  );
  useHotkeys(hotkeys);
  return (
    <>
      <UserMenu user={user}>
        <MenuChoice label="Theme" options={themes} value={theme} onChange={setTheme} />
        <MenuItem
          onSelect={() => {
            setShortcuts(true);
          }}
        >
          Keyboard shortcuts <Kbd>?</Kbd>
        </MenuItem>
      </UserMenu>
      {shortcuts ? (
        <ShortcutsDialog
          onClose={() => {
            setShortcuts(false);
          }}
        />
      ) : null}
    </>
  );
}

export interface TopBarProps {
  readonly project: ProjectSummary | undefined;
  /** The signed-in reviewer; without one there is no menu. */
  readonly user: ReviewerUser | undefined;
}

/** The bar over every page: the app's name, the project the page belongs to, and the reviewer. */
export function TopBar({ project, user }: TopBarProps): ReactElement {
  return (
    <header className="top-bar">
      <div className="top-bar-path">
        <Link to="/" className="wordmark">
          targus
        </Link>
        {project ? (
          <span className="context-path">
            <span className="context-org">
              {project.githubOrg}
              <span className="path-sep">/</span>
            </span>
            <Link
              to="/projects/$projectId"
              params={{ projectId: project.id }}
              activeOptions={{ exact: true }}
            >
              {project.name}
            </Link>
          </span>
        ) : null}
      </div>
      {user ? <AccountMenu user={user} /> : null}
    </header>
  );
}
