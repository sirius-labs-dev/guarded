import { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { seekerRpc } from '@/features/wallet/data-access/mainnet-rpc'

/** Whether the wallet holds a Seeker Genesis Token on mainnet. A read; nothing is signed. */
export function useHasSeekerGenesisToken(address: Address | undefined) {
  return useQuery({
    enabled: !!address,
    queryFn: () => hasSeekerGenesisToken(seekerRpc(address!), address!),
    queryKey: ['has-seeker-genesis-token', address],
    // The public mainnet RPC turns requests away now and then.
    retry: 2,
    staleTime: 60 * 60 * 1000,
  })
}
