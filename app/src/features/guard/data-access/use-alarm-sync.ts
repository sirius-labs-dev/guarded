import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { BACKEND_URL } from '@/features/core/config'
import {
  fetchAlerts,
  hasInstallId,
  newestAlertAt,
  registerWatches,
  takeAlerts,
  useWatched,
} from '@/features/guard/data-access/alarms'
import { isReady, useScenarios } from '@/features/guard/data-access/judge'
import { showAlarm } from '@/features/guard/data-access/notify'
import { useTradeHistory } from '@/features/guard/data-access/trade-history'
import { holdingsFrom } from '@/features/guard/util/holdings'
import { buildWatches } from '@/features/guard/util/watches'

const POLL_MS = 10_000

/**
 * Keeps the rug alarm going while the app runs: tells the backend which pools to watch
 * (tokens bought through the guard, and tokens the user asked to watch), then asks it
 * for alarms every few seconds and raises a local notification for each new one.
 * Used once at the root to do the work and again by the Alarms tab to show its state;
 * both share the same two queries.
 */
export function useAlarmSync() {
  const history = useTradeHistory()
  const watched = useWatched()
  const scenarios = useScenarios()
  const registry = isReady(scenarios.data) ? scenarios.data : undefined

  const holdings = useMemo(() => holdingsFrom(history), [history])
  const watches = useMemo(
    () => buildWatches(watched, holdings, registry?.scenarios ?? []),
    [watched, holdings, registry?.scenarios],
  )
  const key = JSON.stringify(watches)

  // An empty list is sent too, once something was registered, so the backend stops watching.
  const registration = useQuery({
    enabled: !scenarios.isLoading && (watches.length > 0 || hasInstallId()),
    queryFn: () => registerWatches(watches),
    queryKey: ['alarm-registration', BACKEND_URL, key],
    retry: 2,
    staleTime: Number.POSITIVE_INFINITY,
  })

  const poll = useQuery({
    enabled: watches.length > 0 && registration.isSuccess,
    queryFn: async () => {
      const { alerts, registered } = await fetchAlerts(newestAlertAt())
      // The backend's free host keeps nothing across a restart: tell it again what to watch.
      if (registered === false) {
        await registerWatches(watches)
      }
      for (const alert of takeAlerts(alerts)) {
        void showAlarm(alert)
      }
      return Date.now()
    },
    queryKey: ['alarm-poll', BACKEND_URL],
    refetchInterval: POLL_MS,
    retry: false,
  })

  return {
    checkedAt: poll.data ?? null,
    holdings,
    problem: (registration.error ?? poll.error) as Error | null,
    registry,
    rules: registration.data?.rules ?? null,
    watched,
    watches,
  }
}
