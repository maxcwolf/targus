import { type ReactElement, useState } from 'react';

import './Avatar.css';

export interface AvatarProps {
  readonly user: { readonly login: string; readonly avatarUrl: string };
}

/** Someone's GitHub avatar, or a circle with the login's first letter when the image fails. */
export function Avatar({ user }: AvatarProps): ReactElement {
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
