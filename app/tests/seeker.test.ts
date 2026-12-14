// The Seeker Genesis Token badge and the .skr name:  npm test
//
// An emulator's wallet holds neither, so these tests put a stand-in in mainnet's place
// (src/features/wallet/util/seeker-preview.ts) and run the official packages against it:
// the same calls the app makes, on a Genesis Token mint recorded from mainnet.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { getPrimarySkrDomain } from '@solana-mobile/skr-domain'
import {
  decodeSeekerGenesisTokenMint,
  getSeekerGenesisTokens,
  hasSeekerGenesisToken,
  SGT_GROUP_ADDRESS,
} from '@solana-mobile/skr-genesis-token'
import { address } from '@solana/kit'

import {
  ALARM_SLOTS,
  alarmSlotsLine,
  hasFreeAlarmSlot,
  seekerView,
  walletName,
} from '../src/features/wallet/util/seeker'
import {
  PREVIEW_GENESIS_MINT,
  PREVIEW_GENESIS_MINT_DATA,
  PREVIEW_SKR_NAME,
  type SeekerPreview,
  seekerPreviewRpc,
} from '../src/features/wallet/util/seeker-preview'

const WALLET = address('HuYwsnRY7UiNXFgGDTayX1ZRySYGFDDnHHN5mYfFG9eS')
const SOMEONE_ELSE = address('4Dox6MoGd5SqK5b1r2mMoyUWgYN5YLX98wKeXRJWRi61')

const rpc = (preview?: SeekerPreview) => seekerPreviewRpc(WALLET, preview) as any
const bytes = (base64: string) => Uint8Array.from(Buffer.from(base64, 'base64'))

/** What the app does with a wallet: the two reads, then the decision. */
async function seekerOf(preview?: SeekerPreview) {
  const [hasToken, domain] = await Promise.all([
    hasSeekerGenesisToken(rpc(preview), WALLET),
    getPrimarySkrDomain(rpc(preview), WALLET),
  ])
  return seekerView({ domain, hasToken })
}

test('a wallet that holds a Genesis Token shows the badge and gets more alarm slots', async () => {
  const seeker = await seekerOf()
  assert.equal(seeker.verified, true)
  assert.equal(seeker.badge, 'Seeker Genesis Token')
  assert.equal(seeker.alarmSlots, ALARM_SLOTS.seeker)
  assert.ok(ALARM_SLOTS.seeker > ALARM_SLOTS.standard)

  // The official package found it by the token's group, on the recorded mint.
  const [token] = await getSeekerGenesisTokens(rpc(), WALLET)
  assert.equal(token.mint, PREVIEW_GENESIS_MINT)
  assert.equal(decodeSeekerGenesisTokenMint(bytes(PREVIEW_GENESIS_MINT_DATA))?.group, SGT_GROUP_ADDRESS)
})

test('a wallet without one gets no badge and loses nothing', async () => {
  const seeker = await seekerOf({ holdsToken: false, skrName: null })
  assert.deepEqual(seeker, { alarmSlots: ALARM_SLOTS.standard, badge: null, domain: null, verified: false })
  // The standard allowance still covers all four prepared tokens of the judge mode.
  assert.ok(ALARM_SLOTS.standard >= 4)
})

test('a look-alike token is not a Genesis Token', async () => {
  // The recorded mint with one byte of its group address changed: same shape, another group.
  const forged = bytes(PREVIEW_GENESIS_MINT_DATA)
  const group = decodeSeekerGenesisTokenMint(forged)
  assert.ok(group)
  const at = forged.length - 72 + 32 // the group inside the last extension, TokenGroupMember
  forged[at] ^= 0xff
  assert.equal(decodeSeekerGenesisTokenMint(forged), null)
  const seeker = await seekerOf({ mintData: Buffer.from(forged).toString('base64') })
  assert.equal(seeker.badge, null)
  assert.equal(seeker.alarmSlots, ALARM_SLOTS.standard)
})

test('only a clear yes counts: unknown and unreadable give no badge', () => {
  for (const hasToken of [undefined, false]) {
    assert.equal(seekerView({ hasToken }).badge, null)
    assert.equal(seekerView({ hasToken }).alarmSlots, ALARM_SLOTS.standard)
  }
})

test('a wallet is named by its primary .skr name when it has one', async () => {
  const seeker = await seekerOf()
  assert.equal(seeker.domain, PREVIEW_SKR_NAME)
  assert.equal(walletName(WALLET, seeker.domain), 'guarded-demo.skr')
  // No name: the address, shortened.
  assert.equal(walletName(WALLET, (await seekerOf({ skrName: null })).domain), 'HuYw…G9eS')
  assert.equal(walletName(WALLET, undefined, 6), 'HuYwsn…fFG9eS')
})

test('a name that belongs to another wallet is not shown', async () => {
  // The wallet points at a name whose record names a different owner.
  const seeker = await seekerOf({ nameOwner: SOMEONE_ELSE })
  assert.equal(seeker.domain, null)
  assert.equal(seeker.verified, true)
})

test('alarm slots: a full list takes no more, and says how full it is', () => {
  assert.equal(hasFreeAlarmSlot(9, ALARM_SLOTS.standard), true)
  assert.equal(hasFreeAlarmSlot(10, ALARM_SLOTS.standard), false)
  assert.equal(hasFreeAlarmSlot(10, ALARM_SLOTS.seeker), true)
  assert.equal(alarmSlotsLine(3, 10), '3 of 10 alarm slots in use')
  // A list filled as a Seeker owner and looked at without the token: nothing is removed.
  assert.equal(alarmSlotsLine(14, 10), '10 of 10 alarm slots in use')
})
