import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import type { ListQuarantineResponse } from '@targus/core/browser';

import { listQuarantine, queryKeys } from '../../api-client/index.ts';

/** The project's quarantined stories (ADR 0061): counted on its builds page, listed on their own. */
export function useQuarantineList(projectId: string): UseQueryResult<ListQuarantineResponse> {
  return useQuery({
    queryKey: queryKeys.quarantine(projectId),
    queryFn: () => listQuarantine(projectId),
  });
}
