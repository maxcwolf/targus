import { expect, it } from 'vitest';

import { createFakeExec, expoAppFiles, writeAppDir } from './app-dir.fake.ts';
import { detectApp } from './detect-app.ts';
import { planSetup } from './plan-setup.ts';

const guides = 'https://github.com/maxcwolf/targus/blob/main/docs/guide';

it.each([
  ['.circleci/config.yml', 'CircleCI', 'ci-circleci.md'],
  ['.eas/workflows/build.yml', 'EAS Workflows', 'ci-eas.md'],
  ['bitrise.yml', 'another CI service', 'ci-github-actions.md#other-ci-services'],
])('leaves the job to the user of another CI service: %s', async (file, name, page) => {
  const { exec } = createFakeExec({});
  const app = await detectApp(await writeAppDir({ ...expoAppFiles, [file]: 'jobs: {}' }), exec);

  const { byHand, changes } = await planSetup(app, exec, '1.2.3');

  expect(byHand).toEqual([`${name}: add a job for targus, as ${guides}/${page} shows`]);
  expect(changes.map(({ path }) => path)).not.toContain('.github/workflows/targus.yml');
});
