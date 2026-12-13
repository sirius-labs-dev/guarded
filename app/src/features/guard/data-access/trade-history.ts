import { useStore } from '@nanostores/react'

import { persistentAtom } from '@/features/core/data-access/storage'
import type { TradeOutcome } from '@/features/guard/data-access/trade'

const MAX_HISTORY = 30
const $history = persistentAtom<TradeOutcome[]>('trade-history', [])

/** Keeps the outcome of a guarded trade on the device, newest first. */
export function recordOutcome(outcome: TradeOutcome) {
  $history.set(
    [outcome, ...$history.get().filter((item) => item.signature !== outcome.signature)].slice(0, MAX_HISTORY),
  )
}

export const clearTradeHistory = () => $history.set([])

export function useTradeHistory() {
  return useStore($history)
}

export function useOutcome(signature: string | undefined) {
  return useStore($history).find((item) => item.signature === signature)
}
