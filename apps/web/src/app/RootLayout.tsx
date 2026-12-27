import { Outlet, useRouterState } from '@tanstack/react-router';
import { type ReactElement, useRef } from 'react';

import { Announcer } from '../components/Announcer.tsx';
import { isSessionExpired, useMe } from '../features/auth/index.ts';
import { AppRail, TopBar, useProjectContext } from '../features/shell/index.ts';
import { AuthGate } from './AuthGate.tsx';
import { skipToContent, useRouteFocus } from './useRouteFocus.ts';
import './layout.css';

const snapshotRoute = '/builds/$buildId/snapshots/$snapshotId';
const wideRoutes = [snapshotRoute, '/projects/$projectId/library'];

/** The way past them, top bar, icon rail and the auth gate around every page. */
export function RootLayout(): ReactElement {
  const me = useMe();
  const expired = isSessionExpired(me);
  const project = useProjectContext(me.isSuccess);
  // The snapshot page and the library use the whole width for their sidebar and the captures.
  const wide = useRouterState({
    select: (state) =>
      state.matches.some((match) => wideRoutes.some((routeId) => routeId === match.routeId)),
  });
  // On a phone a snapshot needs the room the rail takes; the arrow on it leads back to the build.
  const focused = useRouterState({
    select: (state) => state.matches.some(({ routeId }) => routeId === snapshotRoute),
  });
  const main = useRef<HTMLElement>(null);
  useRouteFocus(main);
  return (
    <Announcer>
      <button
        type="button"
        className="skip-link"
        onClick={() => {
          if (main.current) skipToContent(main.current);
        }}
      >
        Skip to content
      </button>
      <TopBar project={project} user={expired ? undefined : me.data?.user} />
      <div className={focused ? 'shell focused' : 'shell'}>
        {me.data ? <AppRail project={project} /> : null}
        <main ref={main} className={wide ? 'page page-wide' : 'page'}>
          <AuthGate>
            <Outlet />
          </AuthGate>
        </main>
      </div>
    </Announcer>
  );
}
