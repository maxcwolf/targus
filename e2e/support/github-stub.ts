import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

// A stand-in for github.com and api.github.com, just enough for the review flow: the OAuth
// login round trip, installation tokens and accounts, org membership, repository permission, commit
// statuses and the comments of pull requests. The Worker under test is pointed at it through GITHUB_OAUTH_ORIGIN and GITHUB_API_ORIGIN (playwright.config.ts).
// Control routes under /__ let a spec choose who signs in next and read the calls GitHub saw.

/** A commit status the stub received, as a spec asserts on it. */
export interface RecordedCheckRun {
  readonly repo: string;
  readonly sha: string;
  readonly body: Record<string, unknown>;
}

/** A comment on a pull request as it now is, and how often it was written over. */
export interface StubComment {
  readonly id: number;
  readonly repo: string;
  readonly prNumber: number;
  body: string;
  edits: number;
}

/** Logins the stub knows. `octocat` belongs to every org; `outsider` to none. */
const users: Record<string, { id: number; member: boolean }> = {
  octocat: { id: 583231, member: true },
  outsider: { id: 9001, member: false },
};

interface StubState {
  /** The login of the org every installation is on. */
  readonly account: string;
  nextLogin: string;
  nextCheckRunId: number;
  readonly checkRuns: RecordedCheckRun[];
  readonly comments: StubComment[];
}

interface Reply {
  readonly status: number;
  readonly body?: unknown;
  readonly location?: string;
}

interface Call {
  readonly method: string;
  readonly url: URL;
  readonly match: RegExpExecArray;
  readonly body: Record<string, unknown>;
  readonly authorization: string | undefined;
  readonly state: StubState;
}

interface Route {
  readonly method: string;
  readonly path: RegExp;
  readonly reply: (call: Call) => Reply;
}

/** The login behind an OAuth code or access token the stub issued, if it is a known user. */
function loginOf(value: string | undefined): string | null {
  const login = value?.replace(/^(code|token)-/, '') ?? '';
  return login in users ? login : null;
}

function authorize({ url, state }: Call): Reply {
  const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
  redirect.searchParams.set('code', `code-${state.nextLogin}`);
  redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
  return { status: 302, location: redirect.href };
}

function accessToken({ body }: Call): Reply {
  const login = loginOf(typeof body.code === 'string' ? body.code : undefined);
  if (login === null) return { status: 200, body: { error: 'bad_verification_code' } };
  return { status: 200, body: { access_token: `token-${login}`, token_type: 'bearer' } };
}

function user({ authorization }: Call): Reply {
  const login = loginOf(authorization?.replace(/^Bearer /i, ''));
  const known = login === null ? undefined : users[login];
  if (login === null || known === undefined) {
    return { status: 401, body: { message: 'Bad credentials' } };
  }
  // One transparent pixel: the page's CSP allows no other host than GitHub's own.
  const avatar = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  return { status: 200, body: { id: known.id, login, avatar_url: avatar } };
}

function checkRun({ match, body, state }: Call): Reply {
  state.checkRuns.push({ repo: match[1] ?? '', sha: match[2] ?? '', body });
  return { status: 201, body: { id: state.nextCheckRunId++ } };
}

/** Whoever has this GitHub id, as the Worker looks up the login a user has now. */
function userById({ match }: Call): Reply {
  const id = Number(match[1]);
  const found = Object.entries(users).find(([, known]) => known.id === id);
  if (found === undefined) return { status: 404, body: { message: 'Not Found' } };
  return { status: 200, body: { id, login: found[0] } };
}

/** Members can push to every repository; others have what a public repository gives anyone. */
function repoPermission({ match }: Call): Reply {
  const member = users[match[1] ?? '']?.member === true;
  return { status: 200, body: { permission: member ? 'write' : 'read' } };
}

const textOf = (body: Record<string, unknown>): string =>
  typeof body.body === 'string' ? body.body : '';

function addComment({ match, body, state }: Call): Reply {
  const id = 5000 + state.comments.length;
  const [, repo = '', prNumber] = match;
  state.comments.push({ id, repo, prNumber: Number(prNumber), body: textOf(body), edits: 0 });
  return { status: 201, body: { id } };
}

function editComment({ match, body, state }: Call): Reply {
  const comment = state.comments.find(({ id }) => id === Number(match[1]));
  if (comment === undefined) return { status: 404, body: { message: 'Not Found' } };
  comment.body = textOf(body);
  comment.edits += 1;
  return { status: 200, body: { id: comment.id } };
}

/** The App may write to pull requests, and nobody but the App ever comments. */
const commentRoutes: readonly Route[] = [
  {
    method: 'GET',
    path: /^\/repos\/[^/]+\/[^/]+\/installation$/,
    reply: () => ({
      status: 200,
      body: { suspended_at: null, permissions: { pull_requests: 'write' } },
    }),
  },
  {
    method: 'GET',
    path: /^\/repos\/[^/]+\/[^/]+\/issues\/\d+\/comments$/,
    reply: () => ({ status: 200, body: [] }),
  },
  {
    method: 'POST',
    path: /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments$/,
    reply: addComment,
  },
  {
    method: 'PATCH',
    path: /^\/repos\/[^/]+\/[^/]+\/issues\/comments\/(\d+)$/,
    reply: editComment,
  },
  {
    method: 'GET',
    path: /^\/__comments$/,
    reply: ({ url, state }) => ({
      status: 200,
      body: state.comments.filter(({ repo }) => repo === url.searchParams.get('repo')),
    }),
  },
];

const routes: readonly Route[] = [
  ...commentRoutes,
  { method: 'GET', path: /^\/login\/oauth\/authorize$/, reply: authorize },
  { method: 'POST', path: /^\/login\/oauth\/access_token$/, reply: accessToken },
  { method: 'GET', path: /^\/user$/, reply: user },
  { method: 'GET', path: /^\/user\/(\d+)$/, reply: userById },
  {
    method: 'GET',
    path: /^\/repos\/[^/]+\/[^/]+\/collaborators\/([^/]+)\/permission$/,
    reply: repoPermission,
  },
  {
    method: 'POST',
    path: /^\/app\/installations\/\d+\/access_tokens$/,
    reply: () => ({
      status: 201,
      body: { token: 'installation-token', expires_at: '2099-01-01T00:00:00Z' },
    }),
  },
  {
    // Every installation is on an org account no stub user is, so access goes by membership.
    method: 'GET',
    path: /^\/app\/installations\/(\d+)$/,
    reply: ({ match, state }) => {
      const id = Number(match[1]);
      const account = { id: 7_000_000 + id, login: state.account, type: 'Organization' };
      return { status: 200, body: { id, account } };
    },
  },
  {
    // What "New project" lists: the seeded repository and two that have no project yet.
    method: 'GET',
    path: /^\/installation\/repositories$/,
    reply: ({ state }) => ({
      status: 200,
      body: {
        repositories: ['demo', 'mobile-app', 'design-system'].map((name) => ({
          full_name: `${state.account}/${name}`,
          private: name !== 'design-system',
          default_branch: 'main',
        })),
      },
    }),
  },
  {
    method: 'GET',
    path: /^\/orgs\/[^/]+\/members\/([^/]+)$/,
    reply: ({ match }) => ({ status: users[match[1] ?? '']?.member === true ? 204 : 404 }),
  },
  { method: 'POST', path: /^\/repos\/([^/]+\/[^/]+)\/statuses\/([0-9a-f]+)$/, reply: checkRun },
  {
    method: 'POST',
    path: /^\/__next-login$/,
    reply: ({ body, state }) => {
      state.nextLogin = typeof body.login === 'string' ? body.login : 'octocat';
      return { status: 204 };
    },
  },
  {
    method: 'GET',
    path: /^\/__check-runs$/,
    reply: ({ url, state }) => {
      const repo = url.searchParams.get('repo');
      return {
        status: 200,
        body: state.checkRuns.filter((run) => repo === null || run.repo === repo),
      };
    },
  },
];

function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      resolve(text === '' ? {} : (JSON.parse(text) as Record<string, unknown>));
    });
    request.on('error', reject);
  });
}

function send(response: ServerResponse, reply: Reply): void {
  if (reply.location !== undefined) {
    response.writeHead(reply.status, { location: reply.location }).end();
  } else if (reply.body === undefined) {
    response.writeHead(reply.status).end();
  } else {
    const headers = { 'content-type': 'application/json' };
    response.writeHead(reply.status, headers).end(JSON.stringify(reply.body));
  }
}

async function dispatch(state: StubState, request: IncomingMessage, port: number): Promise<Reply> {
  const method = request.method ?? 'GET';
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
  for (const route of routes) {
    const match = route.method === method ? route.path.exec(url.pathname) : null;
    if (match === null) continue;
    const body = method === 'GET' ? {} : await readBody(request);
    return route.reply({
      method,
      url,
      match,
      body,
      authorization: request.headers.authorization,
      state,
    });
  }
  return { status: 404, body: { message: `stub has no ${method} ${url.pathname}` } };
}

/** Start the stub on `port`, every installation on the org `account`; resolves once it listens. */
export function startGitHubStub(port: number, account: string): Promise<Server> {
  const state: StubState = {
    account,
    nextLogin: 'octocat',
    nextCheckRunId: 1000,
    checkRuns: [],
    comments: [],
  };
  const server = createServer((request, response) => {
    dispatch(state, request, port).then(
      (reply) => {
        send(response, reply);
      },
      (error: unknown) => {
        send(response, { status: 500, body: { message: String(error) } });
      },
    );
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve(server);
    });
  });
}

/** Stop a stub started with `startGitHubStub`, dropping any keep-alive connections. */
export function stopGitHubStub(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error === undefined) resolve();
      else reject(error);
    });
    server.closeAllConnections();
  });
}
