import { getBase64Encoder } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { decodeRulesAccount, findRulesAddress } from '@/features/guard/data-access/guard-program'
import { DEFAULT_RULES, rulesFromAccount } from '@/features/guard/data-access/rules'

/**
 * The rules a guarded buy would be held to: the connected wallet's on-chain rules
 * account when it exists, otherwise the defaults a new account would be created with.
 */
export function useRules() {
  const { account } = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const user = account?.address

  const query = useQuery({
    enabled: !!user,
    queryFn: async () => {
      const rulesAddress = await findRulesAddress(user!)
      const { value } = await client.rpc
        .getAccountInfo(rulesAddress, { commitment: 'confirmed', encoding: 'base64' })
        .send()
      const decoded = value ? decodeRulesAccount(new Uint8Array(getBase64Encoder().encode(value.data[0]))) : null
      return { account: decoded, address: rulesAddress }
    },
    queryKey: ['rules', cluster.id, cluster.url, user],
    staleTime: 30_000,
  })

  const onChain = query.data?.account ?? null
  return {
    /** The decoded account, or null when the wallet has none yet. */
    account: onChain,
    isLoading: query.isLoading,
    refetch: query.refetch,
    rules: onChain ? rulesFromAccount(onChain) : DEFAULT_RULES,
    source: onChain ? ('on-chain' as const) : ('default' as const),
  }
}
