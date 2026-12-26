import { useQuery } from '@tanstack/react-query';
import type { BuildWithSummary } from '@targus/core/browser';

import { getBuild, queryKeys } from '../../api-client/index.ts';

/** The build another one was compared with: null when there is none, undefined while it loads. */
export type Baseline = BuildWithSummary | null | undefined;

export function useBaseline(baselineBuildId: string | null): Baseline {
  const baseline = useQuery({
    queryKey: queryKeys.build(baselineBuildId ?? ''),
    queryFn: () => getBuild(baselineBuildId ?? ''),
    enabled: baselineBuildId !== null,
  });
  return baselineBuildId === null ? null : baseline.data;
}
