import { type Address, address, getBase64Encoder } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import type { ReadyRegistry } from '@/features/guard/data-access/judge'
import { findTokenAccount } from '@/features/guard/util/guard-instructions'

export interface JudgeFunds {
  /** Devnet SOL, for network fees. */
  lamports: bigint
  /** Demo quote tokens to spend; null when the wallet has no account for them yet. */
  quoteUnits: bigint | null
}

/** What the connected wallet holds for judge mode: devnet SOL and the demo quote token. */
export function useJudgeFunds(user: Address | undefined, registry: ReadyRegistry | undefined) {
  const { client, cluster } = useAppCluster()
  return useQuery({
    enabled: !!user && !!registry,
    queryFn: async (): Promise<JudgeFunds> => {
      const quoteAccount = await findTokenAccount(user!, address(registry!.quote.mint))
      const { value } = await client.rpc
        .getMultipleAccounts([user!, quoteAccount], { commitment: 'confirmed', encoding: 'base64' })
        .send()
      const data = value[1] ? new Uint8Array(getBase64Encoder().encode(value[1].data[0])) : null
      return {
        lamports: value[0]?.lamports ?? 0n,
        quoteUnits:
          data && data.length >= 72 ? new DataView(data.buffer, data.byteOffset).getBigUint64(64, true) : null,
      }
    },
    queryKey: ['judge-funds', cluster.id, cluster.url, user, registry?.quote.mint],
    refetchInterval: 20_000,
  })
}
