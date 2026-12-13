import { useStore } from '@nanostores/react'

import { persistentAtom } from '@/features/core/data-access/storage'

export interface RecentToken {
  mint: string
  symbol: string | null
  name: string | null
  imageUrl: string | null
  at: number
}

const MAX_RECENT = 6
const $recent = persistentAtom<RecentToken[]>('recent-tokens', [])

export function rememberToken(token: Omit<RecentToken, 'at'>) {
  const rest = $recent.get().filter((item) => item.mint !== token.mint)
  $recent.set([{ ...token, at: Date.now() }, ...rest].slice(0, MAX_RECENT))
}

export const clearRecentTokens = () => $recent.set([])

export function useRecentTokens() {
  return useStore($recent)
}
