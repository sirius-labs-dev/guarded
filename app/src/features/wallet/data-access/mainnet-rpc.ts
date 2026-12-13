import type { getPrimarySkrDomain } from '@solana-mobile/skr-domain'
import type { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'
import { type Address, createSolanaRpc } from '@solana/kit'

// .skr domains and Seeker Genesis Tokens live on mainnet no matter which cluster the app targets.
export const mainnetRpc = createSolanaRpc('https://api.mainnet-beta.solana.com')

type SeekerPreviewModule = typeof import('@/features/wallet/util/seeker-preview')
type SeekerRpc = Parameters<typeof hasSeekerGenesisToken>[0] & Parameters<typeof getPrimarySkrDomain>[0]

/** True only in a debug build started with EXPO_PUBLIC_SEEKER_PREVIEW=1. Never in a release build. */
export const SEEKER_PREVIEW = __DEV__ && process.env.EXPO_PUBLIC_SEEKER_PREVIEW === '1'

/**
 * Where the two Seeker reads go: mainnet, with the connected wallet's public address.
 * Reading is all that happens: nothing is signed and no transaction is sent.
 *
 * An emulator's wallet has no Genesis Token, so a debug build can be started with
 * EXPO_PUBLIC_SEEKER_PREVIEW=1 to answer from a recorded mainnet mint instead. The
 * condition starts with a literal `__DEV__` on purpose: a release build replaces it
 * with `false` and drops the branch, `require` included, so the preview is not part of
 * a release bundle at all.
 */
export function seekerRpc(wallet: Address): SeekerRpc {
  if (__DEV__ && process.env.EXPO_PUBLIC_SEEKER_PREVIEW === '1') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const preview: SeekerPreviewModule = require('@/features/wallet/util/seeker-preview')
    return preview.seekerPreviewRpc(wallet) as unknown as SeekerRpc
  }
  return mainnetRpc
}
