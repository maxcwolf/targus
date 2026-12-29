import type { ReactElement } from 'react';

import { signInUrl } from '../../api-client/index.ts';
import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { useReturnTo } from './useMe.ts';

/**
 * Shown above the page once the session has expired mid-visit. The page stays, so an action
 * that just failed keeps its error; signing in comes back to this same page.
 */
export function SessionExpired(): ReactElement {
  const returnTo = useReturnTo();
  return (
    <Banner
      tone="error"
      role="alert"
      action={
        <a
          className={buttonClass({ variant: 'primary', size: 'small' })}
          href={signInUrl(returnTo)}
        >
          Sign in again
        </a>
      }
    >
      <strong>You are signed out.</strong> Your session expired, so changes are not saved until you
      sign in again.
    </Banner>
  );
}
