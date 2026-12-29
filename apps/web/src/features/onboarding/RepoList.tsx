import { useQuery } from '@tanstack/react-query';
import type { InstallationRepo, ListInstallationReposResponse } from '@targus/core/browser';
import { Link } from '@tanstack/react-router';
import { type ReactElement, useState } from 'react';

import { listInstallationRepos, queryKeys } from '../../api-client/index.ts';
import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { Button } from '../../components/Button.tsx';
import { SearchInput } from '../../components/SearchInput.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView } from '../errors/index.ts';

export interface RepoListProps {
  readonly installationId: number;
  /** The repository being created right now, or null. */
  readonly creating: string | null;
  /** Why the last create failed, or null. */
  readonly error: Error | null;
  readonly onCreate: (repo: string) => void;
}

interface RepoRowProps extends Pick<RepoListProps, 'creating' | 'onCreate'> {
  readonly repo: InstallationRepo;
}

function RepoRow({ repo, creating, onCreate }: RepoRowProps): ReactElement {
  return (
    <li className="repo-row">
      <span className="mono">{repo.repo}</span>
      <span className="lighter">{repo.defaultBranch}</span>
      {repo.projectId === null ? (
        <Button
          size="small"
          variant="primary"
          disabled={creating !== null && creating !== repo.repo}
          busy={creating === repo.repo}
          aria-label={`Create project for ${repo.repo}`}
          onClick={() => {
            onCreate(repo.repo);
          }}
        >
          {creating === repo.repo ? 'Creating…' : 'Create project'}
        </Button>
      ) : (
        <Link
          to="/projects/$projectId"
          params={{ projectId: repo.projectId }}
          className={buttonClass({ size: 'small' })}
          aria-label={`Open the project for ${repo.repo}`}
        >
          Open project
        </Link>
      )}
    </li>
  );
}

interface RepoSearchProps {
  readonly search: string;
  readonly onSearch: (search: string) => void;
}

/** Finds repositories by name, for an account with more than one answer lists. */
function RepoSearch({ search, onSearch }: RepoSearchProps): ReactElement {
  const [text, setText] = useState(search);
  return (
    <form
      role="search"
      className="repo-search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text.trim());
      }}
    >
      <SearchInput label="Repository name" value={text} onChange={setText} />
      <button type="submit" className={buttonClass()}>
        Search
      </button>
    </form>
  );
}

function noRepos(search: string): string {
  return search === ''
    ? 'None yet. Give the App access to a repository in its GitHub settings, then reload.'
    : `No repository that you and the App can see has “${search}” in its name.`;
}

interface FoundReposProps extends Pick<RepoListProps, 'creating' | 'error' | 'onCreate'> {
  readonly found: ListInstallationReposResponse;
  readonly search: string;
}

function FoundRepos({ found, search, error, ...row }: FoundReposProps): ReactElement {
  return (
    <>
      <p className="muted">
        Repositories that you and the GitHub App can see on <strong>{found.account}</strong>.
        {found.truncated ? ' There are more than are listed: search for yours by name.' : null}
      </p>
      {error === null ? null : (
        <Banner tone="error" role="alert">
          {error.message}
        </Banner>
      )}
      {found.repos.length === 0 ? (
        <p className="muted">{noRepos(search)}</p>
      ) : (
        <ul className="repo-list">
          {found.repos.map((repo) => (
            <RepoRow key={repo.repo} repo={repo} {...row} />
          ))}
        </ul>
      )}
    </>
  );
}

/** Step 2: the repositories the installation can see, each with a create or open button. */
export function RepoList({ installationId, ...found }: RepoListProps): ReactElement {
  const [search, setSearch] = useState('');
  const repos = useQuery({
    queryKey: queryKeys.installationRepos(installationId, search),
    queryFn: () => listInstallationRepos(installationId, search),
  });
  // The box stays while a search is on, whatever it finds.
  const searchable = search !== '' || repos.data?.truncated === true;
  return (
    <section className="card onboarding-step" aria-labelledby="onboarding-repo">
      <h2 id="onboarding-repo">2. Repository</h2>
      {searchable ? <RepoSearch search={search} onSearch={setSearch} /> : null}
      {repos.isPending ? <Skeleton label="Loading repositories…" rows={3} /> : null}
      {repos.isLoadingError ? <ErrorView error={repos.error} missing="installation" /> : null}
      {repos.data === undefined ? null : (
        <FoundRepos found={repos.data} search={search} {...found} />
      )}
    </section>
  );
}
