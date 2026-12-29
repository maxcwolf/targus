import { describe, it } from 'vitest';

import { removals } from './absent.ts';
import { firstBuilds, targets } from './first-builds.ts';
import { leftOut } from './left-out.ts';
import { lookalikes } from './lookalikes.ts';
import { mainAfterMerges, noMainBaseline } from './merges.ts';
import { noise } from './noise.ts';
import { notAffected } from './not-affected.ts';
import { runScenario, type ScenarioStorage } from './run-scenario.ts';

// The baseline rules of docs/guide/review.md, as builds and reviews of one project (ADR 0056).
const scenarios = [
  ...firstBuilds,
  ...targets,
  ...mainAfterMerges,
  ...noMainBaseline,
  ...removals,
  ...leftOut,
  ...notAffected,
  ...noise,
  ...lookalikes,
];

/** Run every scenario on `storage`, which is asked for once per scenario. */
export function describeBaselineRules(name: string, storage: () => ScenarioStorage): void {
  describe(`the baseline rules ${name}`, () => {
    it.each(scenarios.map((scenario, index) => ({ ...scenario, index })))(
      '$name',
      ({ index, ...scenario }) => runScenario(storage(), scenario, `rules-${String(index)}`),
    );
  });
}
