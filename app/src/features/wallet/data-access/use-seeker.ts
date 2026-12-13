import { useMobileWallet } from '@wallet-ui/react-native-kit'

import { SEEKER_PREVIEW } from '@/features/wallet/data-access/mainnet-rpc'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { seekerView } from '@/features/wallet/util/seeker'

/**
 * What Guarded knows about the connected wallet as a Seeker owner's wallet: the badge, the
 * .skr name and the alarm allowance. Without a wallet, or without a Genesis Token, this is
 * the standard allowance and nothing else: no screen and no feature depends on it.
 */
export function useSeeker() {
  const { account } = useMobileWallet()
  const address = account?.address
  const token = useHasSeekerGenesisToken(address)
  const domain = useGetPrimarySkrDomain(address)
  return {
    ...seekerView({ domain: address ? domain.data : null, hasToken: address ? token.data : false }),
    address,
    /** A debug build answering from a recording instead of mainnet. */
    isPreview: SEEKER_PREVIEW,
  }
}
