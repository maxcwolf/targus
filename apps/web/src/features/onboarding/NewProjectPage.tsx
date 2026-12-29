import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactElement } from 'react';

import { createInstallationProject, listInstallations, queryKeys } from '../../api-client/index.ts';
import { IncompleteNotice } from '../../components/IncompleteNotice.tsx';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView } from '../errors/index.ts';
import { AccountList } from './AccountList.tsx';
import { RepoList } from './RepoList.tsx';
import { TokenPanel } from './TokenPanel.tsx';
import './onboarding.css';

export interface NewProjectPageProps {
  /** The installation in the URL: set by GitHub after an install, or by choosing an account. */
  readonly installation: number | undefined;
}

/** Creates a project; its repository is then listed as having one. */
function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, repo }: { id: number; repo: string }) => createInstallationProject(id, repo),
    // Not awaited: the token is shown only here, and must not wait for these lists to be read.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      // Every installation's repositories are under this key too.
      void queryClient.invalidateQueries({ queryKey: queryKeys.installations });
    },
  });
}

/** Why creating a project failed, when that was in the installation on screen. */
function errorIn(create: ReturnType<typeof useCreateProject>, installation: number): Error | null {
  return create.variables?.id === installation ? create.error : null;
}

/** `/new`: choose a GitHub account, then a repository; the new project's token is shown once. */
export function NewProjectPage({ installation }: NewProjectPageProps): ReactElement {
  const installations = useQuery({
    queryKey: queryKeys.installations,
    queryFn: listInstallations,
  });
  const create = useCreateProject();

  if (create.data !== undefined) return <TokenPanel created={create.data} />;
  if (installations.isPending) return <Skeleton label="Loading GitHub accounts…" rows={3} />;
  if (installations.isLoadingError) return <ErrorView error={installations.error} />;

  const { installations: accounts, installUrl, incomplete } = installations.data;
  // With one account and nothing chosen, there is nothing to choose.
  const only = accounts.length === 1 ? accounts[0]?.installationId : undefined;
  const selected = installation ?? only;
  return (
    <section className="onboarding">
      <PageTitle parts={['New project']} />
      <p className="lighter">
        <Link to="/">Projects</Link> / New project
      </p>
      <h1 className="page-title">New project</h1>
      <p className="muted">
        A project is one GitHub repository. targus reports a check on its pull requests, so the
        targus GitHub App has to be installed on the account that owns it.
      </p>
      {incomplete ? (
        <IncompleteNotice
          what="accounts"
          onRetry={() => {
            void installations.refetch();
          }}
        />
      ) : null}
      <AccountList accounts={accounts} installUrl={installUrl} selected={selected} />
      {selected === undefined ? null : (
        <RepoList
          key={selected}
          installationId={selected}
          creating={create.isPending ? create.variables.repo : null}
          error={errorIn(create, selected)}
          onCreate={(repo) => {
            create.mutate({ id: selected, repo });
          }}
        />
      )}
    </section>
  );
}
