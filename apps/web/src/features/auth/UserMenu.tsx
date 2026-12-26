import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReviewerUser } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import { logout } from '../../api-client/index.ts';
import { Avatar } from '../../components/Avatar.tsx';
import { forgetDrafts } from '../../components/drafts.ts';
import { CaretIcon } from '../../components/icons.tsx';
import { Menu, MenuItem } from '../../components/Menu.tsx';
import './auth.css';

/** The signed-in reviewer in the header: a menu of `children` (its items) and "Sign out". */
export function UserMenu(props: {
  readonly user: ReviewerUser;
  readonly children: ReactNode;
}): ReactElement {
  const { user, children } = props;
  const queryClient = useQueryClient();
  const signOut = useMutation({
    mutationFn: logout,
    // Every cached response belonged to the old session; refetching `me` now answers 401,
    // which swaps the page for the sign-in panel.
    onSuccess: () => {
      forgetDrafts();
      return queryClient.resetQueries();
    },
  });
  const trigger = (
    <>
      <Avatar user={user} />
      <span className="login">{user.login}</span>
      <CaretIcon />
    </>
  );
  return (
    <div className="user-menu">
      <Menu label={`Account: ${user.login}`} trigger={trigger}>
        {children}
        <MenuItem
          onSelect={() => {
            signOut.mutate();
          }}
        >
          Sign out
        </MenuItem>
      </Menu>
      {signOut.isError ? (
        <p role="alert" className="sign-out-error">
          Could not sign out: you are still signed in. Try again.
        </p>
      ) : null}
    </div>
  );
}
