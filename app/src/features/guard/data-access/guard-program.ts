import { type Address, address, getAddressDecoder, getAddressEncoder, getProgramDerivedAddress } from '@solana/kit'

/** The guard program. The same program id is used on devnet and, later, on mainnet. */
export const GUARD_PROGRAM = address('A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ')

/** The user's rules account: one per wallet, at the address derived from ["rules", wallet]. */
export async function findRulesAddress(user: Address): Promise<Address> {
  const [rules] = await getProgramDerivedAddress({
    programAddress: GUARD_PROGRAM,
    seeds: ['rules', getAddressEncoder().encode(user)],
  })
  return rules
}

export interface RulesAccount {
  owner: Address
  attestor: Address
  quoteMint: Address
  minLiquidity: bigint
  minPoolAgeSecs: number
  maxTop10Bps: number
  maxPriceDeviationBps: number
  maxExitSlippageBps: number
}

const RULES_DISCRIMINATOR = [12, 186, 182, 174, 196, 165, 88, 15]

/** Decodes a rules account (programs/guard/src/state.rs). Returns null for anything else. */
export function decodeRulesAccount(data: Uint8Array): RulesAccount | null {
  if (data.length < 8 + 32 * 3 + 8 + 4 + 2 + 2 + 2 || RULES_DISCRIMINATOR.some((byte, index) => data[index] !== byte)) {
    return null
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const decoder = getAddressDecoder()
  const key = (at: number) => decoder.decode(data.subarray(at, at + 32))
  return {
    attestor: key(40),
    maxExitSlippageBps: view.getUint16(120, true),
    maxPriceDeviationBps: view.getUint16(118, true),
    maxTop10Bps: view.getUint16(116, true),
    minLiquidity: view.getBigUint64(104, true),
    minPoolAgeSecs: view.getUint32(112, true),
    owner: key(8),
    quoteMint: key(72),
  }
}
