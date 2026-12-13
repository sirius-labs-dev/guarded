import { type Address, address } from '@solana/kit'

import { findRulesAddress } from '@/features/guard/data-access/guard-program'
import type { ReadyRegistry } from '@/features/guard/data-access/judge'
import { type Rules, rulesToOnChain } from '@/features/guard/data-access/rules'
import { SendProblem, signSendConfirm, type WalletSender } from '@/features/guard/data-access/send-transaction'
import { GUARD_ERROR_NAMES, readInstructionFailure } from '@/features/guard/util/guard-errors'
import { initRulesInstruction, updateRulesInstruction } from '@/features/guard/util/guard-instructions'

/**
 * Writes the user's limits to their rules account, creating it the first time. The wallet
 * signs; only the owner of a rules account can change it. The account also names whose
 * CoinGecko snapshots it accepts and which token is paid with: in judge mode, the devnet
 * attestor and the demo quote token.
 */
export async function saveRules(
  input: { user: Address; rules: Rules; exists: boolean; registry: ReadyRegistry },
  wallet: WalletSender,
): Promise<{ signature: string; created: boolean }> {
  const rulesAddress = await findRulesAddress(input.user)
  const params = {
    ...rulesToOnChain(input.rules),
    attestor: address(input.registry.attestor),
    quoteMint: address(input.registry.quote.mint),
  }
  const instruction = (input.exists ? updateRulesInstruction : initRulesInstruction)({
    params,
    rules: rulesAddress,
    user: input.user,
  })
  const { err, signature } = await signSendConfirm(input.user, [instruction], wallet)
  if (err) {
    const failure = readInstructionFailure(err)
    const name =
      failure?.code != null ? (GUARD_ERROR_NAMES[failure.code] ?? failure.text) : (failure?.text ?? 'an error')
    throw new SendProblem('other', `The chain refused to save the rules (${name}). Nothing changed.`)
  }
  return { created: !input.exists, signature }
}
