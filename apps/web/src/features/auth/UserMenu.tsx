import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReviewerUser } from '@targus/core/browser';
import { type ReactElement, type ReactNode, useState } from 'react';

import { logout } from '../../api-client/index.ts';
import { CaretIcon } from '../../components/icons.tsx';
import { Menu, MenuItem } from '../../components/Menu.tsx';
import './auth.css';

/** The GitHub avatar, or a circle with the login's first letter when the image fails. */
function Avatar({ user }: { readonly user: ReviewerUser }): ReactElement {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="avatar avatar-fallback" aria-hidden="true">
        {user.login.charAt(0).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className="avatar"
      src={user.avatarUrl}
      alt=""
      width={24}
      height={24}
      onError={() => {
        setFailed(true);
      }}
    />
  );
}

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
    onSuccess: () => queryClient.resetQueries(),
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
