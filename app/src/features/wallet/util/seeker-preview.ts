// A stand-in for mainnet, for the two Seeker reads. An emulator's wallet holds no Seeker
// Genesis Token and no .skr name, so the "Seeker Genesis Token" badge could never be seen or
// tested there. This answers the same RPC calls the official packages make:
//
//   - the Genesis Token mint is a real one, recorded from mainnet on 13 Dec 2026 (the
//     example mint in Solana Mobile's docs), so the official decoder runs on real bytes;
//   - the .skr name is made up ("guarded-demo.skr") and its records are built here.
//
// Used by the tests, and by a debug build started with EXPO_PUBLIC_SEEKER_PREVIEW=1.
// A release build never loads this file (see data-access/mainnet-rpc.ts).

import { getSkrNameAddress, SKR_PARENT } from '@solana-mobile/skr-domain'
import { TOKEN_2022_PROGRAM_ADDRESS } from '@solana-mobile/skr-genesis-token'
import { type Address, address, getAddressEncoder } from '@solana/kit'

export const PREVIEW_GENESIS_MINT = address('5mXbkqKz883aufhAsx3p5Z1NcvD2ppZbdTTznM6oUKLj')
export const PREVIEW_SKR_NAME = 'guarded-demo.skr'

/** The mint account of PREVIEW_GENESIS_MINT as mainnet returned it (450 bytes, base64). */
export const PREVIEW_GENESIS_MINT_DATA =
  'AQAAAOWKqhdAvydh2LouHq0lKwjraNJka0hmiNGggbQhTCm9AQAAAAAAAAAAAQEAAADliqoXQL8nYdi6Lh6tJSsI62jSZGtIZojR' +
  'oIG0IUwpvQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAARIAQADliqoXQL8nYdi6Lh6tJSsI62jSZGtIZojRoIG0IUwpveWJkm0XmBofiHcH5IkGhI6YGUP+gVGT' +
  'mnUrqnPiEJ7pDAAgAOWKqhdAvydh2LouHq0lKwjraNJka0hmiNGggbQhTCm9AwAgAOWKqhdAvydh2LouHq0lKwjraNJka0hmiNGg' +
  'gbQhTCm9FgBAAOWKqhdAvydh2LouHq0lKwjraNJka0hmiNGggbQhTCm9Rtbm56e2Wpp6IcN4mzsGGaAfQo0zuMd+o6vhmFUcUrgX' +
  'AEgARtbm56e2Wpp6IcN4mzsGGaAfQo0zuMd+o6vhmFUcUrjliZJtF5gaH4h3B+SJBoSOmBlD/oFRk5p1K6pz4hCe6RQAAAAAAAAA'

const ANS_PROGRAM = 'ALTNSZ46uaAUU7XUV6awvdorLGqAsPwa9shm7h4uP2FK'
const TLD_HOUSE_PROGRAM = 'TLDHkysf5pCnKsVA4gXpNvmy7psXLPEu4LAdDJthT9S'
const MAIN_DOMAIN_DISCRIMINATOR = [109, 239, 227, 199, 98, 226, 66, 175]

export type SeekerPreview = {
  /** The mint data returned for the token the wallet holds. */
  mintData?: string
  /** Who the name record says owns the name. The wallet itself by default. */
  nameOwner?: Address
  /** The wallet's primary .skr name, or null for none. */
  skrName?: string | null
  /** Whether the wallet holds the token at all. */
  holdsToken?: boolean
}

const encoder = getAddressEncoder()
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

function text(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value)
  const out = new Uint8Array(4 + bytes.length)
  new DataView(out.buffer).setUint32(0, bytes.length, true)
  out.set(bytes, 4)
  return out
}

/** The account that says which name a wallet chose as its primary one. */
function mainDomainAccount(nameAccount: Address, label: string): Uint8Array {
  const tld = text('.skr')
  const domain = text(label)
  const out = new Uint8Array(40 + tld.length + domain.length)
  out.set(MAIN_DOMAIN_DISCRIMINATOR, 0)
  out.set(encoder.encode(nameAccount), 8)
  out.set(tld, 40)
  out.set(domain, 40 + tld.length)
  return out
}

/** The name's own record: its parent (.skr) and its owner. Never expires. */
function nameRecord(owner: Address): Uint8Array {
  const out = new Uint8Array(200)
  out.set(encoder.encode(SKR_PARENT), 8)
  out.set(encoder.encode(owner), 40)
  return out
}

const account = (data: Uint8Array | string, owner: string) => ({
  data: [typeof data === 'string' ? data : toBase64(data), 'base64'],
  executable: false,
  lamports: 1_000_000n,
  owner,
  space: 0n,
})

const answer = <T>(run: () => Promise<T> | T) => ({ send: async () => run() })

/** An RPC that answers the Seeker reads for `wallet` as if it were a Seeker owner's wallet. */
export function seekerPreviewRpc(wallet: Address, preview: SeekerPreview = {}) {
  const {
    holdsToken = true,
    mintData = PREVIEW_GENESIS_MINT_DATA,
    nameOwner = wallet,
    skrName = PREVIEW_SKR_NAME,
  } = preview
  const label = skrName ? skrName.replace(/\.skr$/, '') : null

  return {
    getAccountInfo: (target: Address) =>
      answer(async () => {
        if (!label) {
          return { value: null }
        }
        const nameAccount = await getSkrNameAddress(label)
        return target === nameAccount
          ? { value: account(nameRecord(nameOwner), ANS_PROGRAM) }
          : { value: account(mainDomainAccount(nameAccount, label), TLD_HOUSE_PROGRAM) }
      }),
    getMultipleAccounts: (targets: Address[]) =>
      answer(() => ({
        value: targets.map((target) =>
          target === PREVIEW_GENESIS_MINT ? account(mintData, TOKEN_2022_PROGRAM_ADDRESS) : null,
        ),
      })),
    getTokenAccountsByOwner: () =>
      answer(() => ({
        value: holdsToken
          ? [
              {
                account: { data: { parsed: { info: { mint: PREVIEW_GENESIS_MINT, tokenAmount: { amount: '1' } } } } },
                pubkey: wallet,
              },
            ]
          : [],
      })),
  }
}
