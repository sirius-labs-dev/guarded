import { useQuery } from '@tanstack/react-query'

import { BackendError, backendFetch } from '@/features/guard/data-access/backend'
import type { Report } from '@/features/guard/data-access/report-types'

/** The CoinGecko risk report for a token (or for the token a pool address trades). */
export function useReport(address: string | undefined) {
  return useQuery({
    enabled: !!address,
    queryFn: () => backendFetch<Report>(`/api/report?mint=${address}`),
    queryKey: ['report', address],
    refetchInterval: 30_000,
    // An unknown token stays unknown; anything else is worth one more try.
    retry: (count, error) => !(error instanceof BackendError && error.status >= 400 && error.status < 500) && count < 1,
    staleTime: 15_000,
  })
}
