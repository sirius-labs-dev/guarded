import { getPrimarySkrDomain } from '@solana-mobile/skr-domain'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { seekerRpc } from '@/features/wallet/data-access/mainnet-rpc'

/** The .skr name the wallet's owner chose as its primary one, read from mainnet. */
export function useGetPrimarySkrDomain(address: Address | undefined) {
  return useQuery({
    enabled: !!address,
    queryFn: () => getPrimarySkrDomain(seekerRpc(address!), address!),
    queryKey: ['get-primary-skr-domain', address],
    retry: 2,
    // Primary names rarely change; don't hit the public mainnet RPC on every mount.
    staleTime: 60 * 60 * 1000,
  })
}
