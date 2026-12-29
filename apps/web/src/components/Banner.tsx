import type { ReactElement, ReactNode } from 'react';

import './Banner.css';

export interface BannerProps {
  readonly tone?: 'info' | 'warning' | 'error' | 'success';
  /** `alert` interrupts a screen reader; `status` waits its turn. Without one it is plain text. */
  readonly role?: 'alert' | 'status';
  readonly label?: string;
  /** What to do about it, beside the message. */
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

/** A message about the page, above what it is about. */
export function Banner(props: BannerProps): ReactElement {
  const { tone = 'info', role, label, action, children } = props;
  return (
    <div className={`banner banner-${tone}`} role={role} aria-label={label}>
      <div className="banner-message">{children}</div>
      {action}
    </div>
  );
}
