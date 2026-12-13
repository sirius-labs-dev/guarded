import { isAddress } from '@solana/kit'

const WSOL = 'So11111111111111111111111111111111111111112'
/** Addresses that turn up in shared links but are never the token someone means. */
const NOT_A_TOKEN = new Set([
  WSOL,
  '11111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
])

/**
 * Finds the Solana address in whatever a person pasted, scanned or shared: a bare
 * address, a `solana:` link, or a link from a DEX, explorer or launchpad site.
 *
 * Returns the first valid address that is not SOL or a system program. The address may
 * be a pool rather than a token (DEX links often carry the pool); the backend resolves
 * that, so it is returned as it is.
 */
export function parseTokenInput(text: string | null | undefined): string | null {
  if (!text) {
    return null
  }
  // A candidate must stand on its own: a longer run of letters and digits is a typo or
  // something else, and no piece of it is taken as an address.
  const candidates = [...text.matchAll(/(^|[^A-Za-z0-9])([1-9A-HJ-NP-Za-km-z]{32,44})(?![A-Za-z0-9])/g)].map(
    (match) => match[2],
  )
  const addresses = candidates.filter((candidate) => isAddress(candidate))
  return addresses.find((address) => !NOT_A_TOKEN.has(address)) ?? null
}
