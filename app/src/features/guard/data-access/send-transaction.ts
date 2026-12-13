// Signing a transaction with the user's wallet (Mobile Wallet Adapter), sending it and
// waiting for the chain's answer. Shared by guarded trades and by saving the rules.
//
// The transaction is sent without the RPC's pre-check, so one the guard program rejects
// still lands on-chain, where anyone can look at it in an explorer.

import {
  type Address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getTransactionCodec,
  type Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Signature,
} from '@solana/kit'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

export type SendStage = 'preparing' | 'wallet' | 'sending' | 'confirming'

export type SendProblemKind = 'needs-funds' | 'rules-mismatch' | 'not-ready' | 'expired' | 'other'

/** Something that stops a transaction before the chain decides on it, with a sentence for the user. */
export class SendProblem extends Error {
  constructor(
    public kind: SendProblemKind,
    message: string,
  ) {
    super(message)
  }
}

export interface WalletSender {
  client: SolanaClient
  signTransactions: ReturnType<typeof useMobileWallet>['signTransactions']
  onStage?: (stage: SendStage) => void
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function retry<T>(call: () => Promise<T>, attempts = 5): Promise<T> {
  let last: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await call()
    } catch (error) {
      last = error
      await sleep(500 * (attempt + 1))
    }
  }
  throw last
}

/**
 * Signs, sends and waits. Resolves once the chain has decided: `err` is null when the
 * transaction went through, otherwise the chain's error. Throws a SendProblem when the
 * chain never decided.
 */
export async function signSendConfirm(
  user: Address,
  instructions: Instruction[],
  wallet: WalletSender,
): Promise<{ signature: Signature; err: unknown }> {
  const { client } = wallet
  const stage = wallet.onStage ?? (() => {})

  const { value: latest } = await retry(() => client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(), 3)
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(user, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  )
  const transaction = compileTransaction(message)

  stage('wallet')
  const signedByWallet = await wallet.signTransactions(transaction)
  const codec = getTransactionCodec()
  const signed = codec.decode(codec.encode(signedByWallet))
  const signature = getSignatureFromTransaction(signed)
  const wire = getBase64EncodedWireTransaction(signed)

  // From here on the wallet has signed. A network hiccup must not lose the transaction:
  // sending the same signed bytes again is harmless, so every call is retried.
  stage('sending')
  const submit = () =>
    client.rpc
      .sendTransaction(wire, {
        encoding: 'base64',
        maxRetries: 3n,
        preflightCommitment: 'confirmed',
        skipPreflight: true,
      })
      .send()
  try {
    await retry(submit)
  } catch (error) {
    throw new SendProblem(
      'other',
      `The wallet signed, but devnet could not be reached, so nothing was sent. (${error instanceof Error ? error.message : String(error)})`,
    )
  }

  stage('confirming')
  let expired = false
  for (let attempt = 0; attempt < 75 && !expired; attempt++) {
    await sleep(attempt < 5 ? 800 : 1200)
    try {
      const status = (await client.rpc.getSignatureStatuses([signature]).send()).value[0]
      if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) {
        return { err: status.err, signature }
      }
      if (attempt % 5 === 4) {
        const height = await client.rpc.getBlockHeight({ commitment: 'confirmed' }).send()
        if (height > latest.lastValidBlockHeight) {
          expired = true
        } else {
          // The public devnet RPC sometimes drops a transaction.
          await submit().catch(() => undefined)
        }
      }
    } catch {
      // Not reachable right now: keep asking.
    }
  }
  throw new SendProblem(
    'expired',
    expired
      ? 'Devnet never took the transaction and it has expired. Nothing changed. Try again.'
      : `Devnet could not be asked what happened to the transaction. It may still have landed: look up ${signature.slice(0, 8)}… in your wallet's history before trying again.`,
  )
}
