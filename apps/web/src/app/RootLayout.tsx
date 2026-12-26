import { Outlet, useRouterState } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { isSessionExpired, useMe } from '../features/auth/index.ts';
import { AppRail, TopBar, useProjectContext } from '../features/shell/index.ts';
import { AuthGate } from './AuthGate.tsx';
import './layout.css';

const wideRoutes = ['/builds/$buildId/snapshots/$snapshotId', '/projects/$projectId/library'];

/** Top bar, icon rail and the auth gate around every page. */
export function RootLayout(): ReactElement {
  const me = useMe();
  const expired = isSessionExpired(me);
  const project = useProjectContext(me.isSuccess);
  // The snapshot page and the library use the whole width for their sidebar and the captures.
  const wide = useRouterState({
    select: (state) =>
      state.matches.some((match) => wideRoutes.some((routeId) => routeId === match.routeId)),
  });
  return (
    <>
      <TopBar project={project} user={expired ? undefined : me.data?.user} />
      <div className="shell">
        {me.data ? <AppRail project={project} /> : null}
        <main className={wide ? 'page page-wide' : 'page'}>
          <AuthGate>
            <Outlet />
          </AuthGate>
        </main>
      </div>
    </>
  );
}
