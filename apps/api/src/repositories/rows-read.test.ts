import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';

import { newBuild, newProject, sha } from '../../test/support/fixtures.ts';
import type { BuildRecord, NewsLine } from '../ports/build-repository.ts';
import { D1BuildRepository } from './build.repository.ts';
import { createProjectRepository } from './project.repository.ts';

// D1 bills every row a query reads, 5 million a day on its free plan. A plan without a scan is not
// enough: a search may still walk every build of a branch, for every build of the branch. So these
// count the rows, on a project with a history.

const builds = 400;
const scope = { platform: 'ios', target: '' } as const;
const main = { branch: 'main', prNumber: null };

/** How many rows D1 reads for the statements of `run`. */
async function rowsRead(run: (repository: D1BuildRepository) => Promise<unknown>): Promise<number> {
  const sent: D1PreparedStatement[] = [];
  const database = new Proxy(env.DB, {
    get(target, key) {
      if (key !== 'prepare') return Reflect.get(target, key) as unknown;
      return (query: string) => {
        const statement = target.prepare(query);
        return new Proxy(statement, {
          get(prepared, method) {
            const value = Reflect.get(prepared, method) as unknown;
            if (method !== 'bind') {
              return typeof value === 'function' ? (value.bind(prepared) as unknown) : value;
            }
            return (...parameters: unknown[]) => {
              const bound = prepared.bind(...parameters);
              sent.push(bound);
              return bound;
            };
          },
        });
      };
    },
  });
  await run(new D1BuildRepository(database));
  let rows = 0;
  for (const statement of sent) rows += (await statement.all()).meta.rows_read;
  return rows;
}

let projectId = '';
const shaOf = (number: number): string => sha(number.toString(16));

/** Stores builds `from` to `to` of the project on `line`, each of a commit of its own. */
async function store(
  from: number,
  to: number,
  line: { readonly branch: string; readonly prNumber: number | null },
): Promise<void> {
  const repository = new D1BuildRepository(env.DB);
  for (let number = from; number <= to; number += 1) {
    const build = { ...line, status: 'passed', sha: shaOf(number) } as const;
    await repository.create(newBuild(`rr-${String(number)}`, projectId, build));
  }
}

beforeAll(async () => {
  const project = await createProjectRepository(env.DB).create(newProject('rows-read'));
  projectId = project.id;
  await store(1, builds, main);
  await store(builds + 1, builds + 2, { branch: 'feature', prNumber: 7 });
});

describe('rows read on D1 for the baseline of a project with a long history', () => {
  it('the baseline of a build, by the commits its branch starts from', async () => {
    const shas = Array.from({ length: 100 }, (_, index) => shaOf(builds + 100 - index));
    const near = (on: D1BuildRepository) => on.findBaselineForShas(projectId, scope, shas);

    expect((await near(new D1BuildRepository(env.DB)))?.number).toBe(builds + 2);
    // Two for each commit named, which SQLite takes from the list, and what it finds of each.
    expect(await rowsRead(near)).toBeLessThan(320);
  });

  it('the latest baseline of the default branch, which every view of the library asks for', async () => {
    const latest = (repository: D1BuildRepository) =>
      repository.findLatestBaselineOnLine(projectId, scope, main);

    expect((await latest(new D1BuildRepository(env.DB)))?.number).toBe(builds);
    expect(await rowsRead(latest)).toBeLessThan(20);
  });

  it('that baseline when an old commit was built again', async () => {
    const line = { branch: 'again', prNumber: null };
    const repository = new D1BuildRepository(env.DB);
    await store(500, 520, line);
    const again = { ...line, status: 'passed', sha: shaOf(510) } as const;
    await repository.create(newBuild('rr-again', projectId, again));
    const latest = (on: D1BuildRepository) => on.findLatestBaselineOnLine(projectId, scope, line);

    expect((await latest(repository))?.id).toBe('rr-520');
    expect(await rowsRead(latest)).toBeLessThan(30);
  });
});

describe('rows read on D1 for what is shown of a project with a long history', () => {
  const middle = async (): Promise<BuildRecord> => {
    const build = await new D1BuildRepository(env.DB).findAnyById(`rr-${String(builds / 2)}`);
    if (build === null) throw new Error('not stored');
    return build;
  };

  it('the newer build a build page asks for again and again', async () => {
    const build = await middle();

    expect(await rowsRead((repository) => repository.findNewerOnLine(build))).toBeLessThan(20);
  });

  it('how a branch and a pull request stand, which a message to Slack asks for', async () => {
    const of = (line: NewsLine) =>
      rowsRead((repository) => repository.listNewestOnLine(projectId, line));

    expect(await of({ branch: 'main' })).toBeLessThan(20);
    expect(await of({ prNumber: 7 })).toBeLessThan(20);
  });

  it('the platforms and targets of a branch, and the newest build of each', async () => {
    expect(
      await rowsRead((repository) => repository.listBaselineScopesOnBranch(projectId, 'main')),
    ).toBeLessThan(20);
    expect(
      await rowsRead((repository) =>
        repository.listNewestCompletedOnBranch(projectId, 'main', { pullRequests: false }),
      ),
    ).toBeLessThan(20);
  });
});
