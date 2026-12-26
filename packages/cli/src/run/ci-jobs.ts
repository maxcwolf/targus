/** Every CI variable targus reads. `config.ts` is what takes them from the process. */
export const ciVariables = [
  'GITHUB_HEAD_REF',
  'GITHUB_REF',
  'GITHUB_REF_NAME',
  'GITHUB_REPOSITORY',
  'GITHUB_RUN_ID',
  'GITHUB_SERVER_URL',
  'CIRCLE_BRANCH',
  'CIRCLE_BUILD_URL',
  'CIRCLE_PR_NUMBER',
  'CIRCLE_PULL_REQUEST',
  'CIRCLE_SHA1',
  'BITRISE_BUILD_URL',
  'BITRISE_GIT_BRANCH',
  'BITRISE_GIT_COMMIT',
  'BITRISE_PULL_REQUEST',
  'BUILDKITE_BRANCH',
  'BUILDKITE_BUILD_URL',
  'BUILDKITE_COMMIT',
  'BUILDKITE_PULL_REQUEST',
  'CM_BRANCH',
  'CM_BUILD_ID',
  'CM_COMMIT',
  'CM_PROJECT_ID',
  'CM_PULL_REQUEST_NUMBER',
  'EAS_BUILD_GIT_COMMIT_HASH',
  'CI_COMMIT_BRANCH',
  'CI_COMMIT_REF_NAME',
  'CI_EXTERNAL_PULL_REQUEST_IID',
  'CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_NAME',
  'CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_SHA',
  'CI_JOB_URL',
  'CI_MERGE_REQUEST_SOURCE_BRANCH_NAME',
] as const;
type CiVariable = (typeof ciVariables)[number];

/** The pull request in the event file GitHub Actions writes for a job. */
export interface GitHubPullRequest {
  readonly number: number;
  /** The commit pushed to the pull request, which `actions/checkout` merges with the base. */
  readonly headSha: string;
}

export type CiEnv = Readonly<Partial<Record<CiVariable, string | undefined>>> & {
  readonly githubPullRequest?: GitHubPullRequest | undefined;
};

/** What a CI service says about the job targus runs in; undefined for what it does not say. */
export interface CiJob {
  readonly branch?: string | undefined;
  readonly prNumber?: number | undefined;
  /** The commit under test. HEAD may be a merge of it that the service made. */
  readonly commit?: string | undefined;
  readonly url?: string | undefined;
}

function present(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === '' ? undefined : value.trim();
}

/** A pull request number; the services say `false` or nothing when there is none. */
function pullRequest(value: string | undefined): number | undefined {
  const text = present(value);
  if (text === undefined || !/^\d+$/.test(text)) return undefined;
  return Number(text) > 0 ? Number(text) : undefined;
}

/** The full sha a service gives; Buildkite may say `HEAD`. */
function commit(value: string | undefined): string | undefined {
  const text = present(value);
  return text !== undefined && /^[0-9a-f]{40}$/.test(text) ? text : undefined;
}

/** The first match of `pattern` in the variable. */
function part(value: string | undefined, pattern: RegExp): string | undefined {
  return present(value)?.match(pattern)?.[1];
}

function gitHubBranch(env: CiEnv): string | undefined {
  const head = present(env.GITHUB_HEAD_REF);
  if (head !== undefined) return head;
  const ref = present(env.GITHUB_REF);
  if (ref?.startsWith('refs/pull/') === true) return undefined;
  return present(env.GITHUB_REF_NAME) ?? ref?.replace(/^refs\/heads\//, '');
}

function gitHubActions(env: CiEnv): CiJob {
  const [server, repo, run] = [env.GITHUB_SERVER_URL, env.GITHUB_REPOSITORY, env.GITHUB_RUN_ID];
  const isRun = [server, repo, run].every((value) => present(value) !== undefined);
  return {
    branch: gitHubBranch(env),
    prNumber:
      env.githubPullRequest?.number ?? pullRequest(part(env.GITHUB_REF, /^refs\/pull\/(\d+)\//)),
    commit: commit(env.githubPullRequest?.headSha),
    url: isRun ? `${server ?? ''}/${repo ?? ''}/actions/runs/${run ?? ''}` : undefined,
  };
}

function circleCi(env: CiEnv): CiJob {
  return {
    branch: present(env.CIRCLE_BRANCH),
    prNumber:
      pullRequest(part(env.CIRCLE_PULL_REQUEST, /\/pull\/(\d+)\/?$/)) ??
      pullRequest(env.CIRCLE_PR_NUMBER),
    commit: commit(env.CIRCLE_SHA1),
    url: present(env.CIRCLE_BUILD_URL),
  };
}

function bitrise(env: CiEnv): CiJob {
  return {
    branch: present(env.BITRISE_GIT_BRANCH),
    prNumber: pullRequest(env.BITRISE_PULL_REQUEST),
    commit: commit(env.BITRISE_GIT_COMMIT),
    url: present(env.BITRISE_BUILD_URL),
  };
}

function buildkite(env: CiEnv): CiJob {
  return {
    branch: present(env.BUILDKITE_BRANCH),
    prNumber: pullRequest(env.BUILDKITE_PULL_REQUEST),
    commit: commit(env.BUILDKITE_COMMIT),
    url: present(env.BUILDKITE_BUILD_URL),
  };
}

function codemagic(env: CiEnv): CiJob {
  const [project, build] = [present(env.CM_PROJECT_ID), present(env.CM_BUILD_ID)];
  return {
    branch: present(env.CM_BRANCH),
    prNumber: pullRequest(env.CM_PULL_REQUEST_NUMBER),
    commit: commit(env.CM_COMMIT),
    url:
      project === undefined || build === undefined
        ? undefined
        : `https://codemagic.io/app/${project}/build/${build}`,
  };
}

/** EAS tells a job its commit and nothing else: `--branch` and `--pr` say the rest. */
function eas(env: CiEnv): CiJob {
  return { commit: commit(env.EAS_BUILD_GIT_COMMIT_HASH) };
}

/**
 * GitLab CI, for a repository that is mirrored from GitHub. The number of a merge request is not
 * sent: it is GitLab's own, and names some other pull request on GitHub.
 */
function gitLab(env: CiEnv): CiJob {
  return {
    branch:
      present(env.CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_NAME) ??
      present(env.CI_MERGE_REQUEST_SOURCE_BRANCH_NAME) ??
      present(env.CI_COMMIT_BRANCH) ??
      present(env.CI_COMMIT_REF_NAME),
    prNumber: pullRequest(env.CI_EXTERNAL_PULL_REQUEST_IID),
    commit: commit(env.CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_SHA),
    url: present(env.CI_JOB_URL),
  };
}

/** Each service, by how its variables start. GitLab's prefix is the vaguest, so it comes last. */
const services: readonly (readonly [prefix: string, read: (env: CiEnv) => CiJob])[] = [
  ['GITHUB_', gitHubActions],
  ['CIRCLE_', circleCi],
  ['BITRISE_', bitrise],
  ['BUILDKITE_', buildkite],
  ['CM_', codemagic],
  ['EAS_', eas],
  ['CI_', gitLab],
];

/** What the CI service this runs on says about the job; nothing outside CI. */
export function readCiJob(env: CiEnv): CiJob {
  const set = ciVariables.filter((name) => present(env[name]) !== undefined);
  const service = services.find(([prefix]) => set.some((name) => name.startsWith(prefix)));
  return service === undefined ? {} : service[1](env);
}
