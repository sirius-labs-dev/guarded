import { useStore } from '@nanostores/react'

import { persistentAtom } from '@/features/core/data-access/storage'

/**
 * judge: reports use the real token's CoinGecko data; buys happen on devnet, on a mirror
 *   of the token, through the same guard program. This is what a hackathon judge uses.
 * mainnet: report and a live Jupiter quote only. Nothing is signed.
 */
export type GuardMode = 'judge' | 'mainnet'

const $mode = persistentAtom<GuardMode>('guard-mode', 'judge')

export const setGuardMode = (mode: GuardMode) => $mode.set(mode)

export function useGuardMode() {
  return useStore($mode)
}
