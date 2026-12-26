import { useQuery } from '@tanstack/react-query';
import type { BuildWithSummary } from '@targus/core/browser';

import { getBuild, queryKeys } from '../../api-client/index.ts';

/** The build another one was compared with: null when there is none, undefined while it loads. */
export function useBaseline(baselineBuildId: string | null): BuildWithSummary | null | undefined {
  const baseline = useQuery({
    queryKey: queryKeys.build(baselineBuildId ?? ''),
    queryFn: () => getBuild(baselineBuildId ?? ''),
    enabled: baselineBuildId !== null,
  });
  return baselineBuildId === null ? null : baseline.data;
}
