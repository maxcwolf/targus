import type { ReactElement } from 'react';

import { signInUrl } from '../../api-client/index.ts';
import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { useReturnTo, useSignInProblem } from './useMe.ts';
import './auth.css';

/** Shown instead of any page while there is no session. Returns to the current page after. */
export function SignIn(): ReactElement {
  const returnTo = useReturnTo();
  const problem = useSignInProblem();
  return (
    <section className="card sign-in">
      <PageTitle parts={['Sign in']} />
      <p className="wordmark wordmark-large">targus</p>
      <h1>Sign in to review</h1>
      {problem === null ? null : (
        <Banner tone="error" role="alert">
          {problem}
        </Banner>
      )}
      <p className="muted">
        targus uses your GitHub account to check that you belong to the project&apos;s org.
      </p>
      <a className={buttonClass({ variant: 'primary', size: 'large' })} href={signInUrl(returnTo)}>
        Sign in with GitHub
      </a>
    </section>
  );
}
