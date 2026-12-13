// The rug alarm's bookkeeping:  npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  type AlarmAlert,
  buildWatches,
  mergeAlerts,
  timeAgo,
  type WatchedToken,
} from '../src/features/guard/util/watches'

const watched = (mint: string, symbol: string | null = 'AAA'): WatchedToken => ({
  addedAt: 1,
  imageUrl: null,
  mint,
  name: null,
  symbol,
})

test('a held token is watched on its demo pool and on CoinGecko; a watched one on CoinGecko', () => {
  const pools = [{ mirrorMint: 'mirror-1', poolQuoteVault: 'vault-1' }]
  const held = [{ mint: 'real-1', mirrorMint: 'mirror-1', symbol: 'TROLL' }]
  assert.deepEqual(buildWatches([watched('real-2')], held, pools), [
    { cluster: 'devnet', mint: 'mirror-1', quoteVault: 'vault-1', symbol: 'TROLL' },
    { cluster: 'mainnet', mint: 'real-1', symbol: 'TROLL' },
    { cluster: 'mainnet', mint: 'real-2', symbol: 'AAA' },
  ])
  // Held and watched at once: one entry per pool.
  assert.equal(buildWatches([watched('real-1')], held, pools).length, 2)
  // Without the registry the demo pool is unknown: the real token is still watched.
  assert.deepEqual(buildWatches([], held, []), [{ cluster: 'mainnet', mint: 'real-1', symbol: 'TROLL' }])
  // A token CoinGecko has no symbol for is sent without one.
  assert.deepEqual(buildWatches([watched('real-3', null)], [], []), [{ cluster: 'mainnet', mint: 'real-3' }])
  assert.equal(
    buildWatches(
      Array.from({ length: 80 }, (_, i) => watched(`m${i}`)),
      [],
      [],
    ).length,
    50,
  )
})

const alert = (at: number, part: Partial<AlarmAlert> = {}): AlarmAlert => ({
  at,
  body: 'body',
  cluster: 'devnet',
  dropPct: 60,
  from: 10,
  kind: 'liquidity_drop',
  mint: 'mirror-1',
  title: 'title',
  to: 4,
  windowSec: 5,
  ...part,
})

test('an alarm is new once, and the list is newest first', () => {
  const first = mergeAlerts([], [alert(100), alert(200)])
  assert.deepEqual(
    first.fresh.map((a) => a.at),
    [100, 200],
  )
  assert.deepEqual(
    first.all.map((a) => a.at),
    [200, 100],
  )

  const again = mergeAlerts(first.all, [alert(200), alert(300), alert(300)])
  assert.deepEqual(
    again.fresh.map((a) => a.at),
    [300],
  )
  assert.deepEqual(
    again.all.map((a) => a.at),
    [300, 200, 100],
  )

  // The same moment for another token or another kind is another alarm.
  assert.equal(
    mergeAlerts(first.all, [alert(200, { mint: 'mirror-2' }), alert(200, { kind: 'price_drop' })]).fresh.length,
    2,
  )
  assert.equal(
    mergeAlerts(
      [],
      Array.from({ length: 70 }, (_, i) => alert(i)),
    ).all.length,
    50,
  )
})

test('times read the way people say them', () => {
  const now = 10_000_000
  assert.equal(timeAgo(now - 20_000, now), 'just now')
  assert.equal(timeAgo(now - 3 * 60_000, now), '3 min ago')
  assert.equal(timeAgo(now - 5 * 3_600_000, now), '5 h ago')
  assert.equal(timeAgo(now - 3 * 86_400_000, now), '3 days ago')
  assert.equal(timeAgo(now + 5_000, now), 'just now')
})

test('a slow request is announced once, and taken back when the last slow one ends', async () => {
  const { slowTracker } = await import('../src/features/guard/util/slow-requests')
  const seen: boolean[] = []
  const track = slowTracker(20, (slow) => seen.push(slow))
  const wait = (ms: number) => new Promise<string>((resolve) => setTimeout(() => resolve('done'), ms))

  // A quick request never shows the notice.
  assert.equal(await track(wait(1)), 'done')
  assert.deepEqual(seen, [])

  // Two slow ones overlap: one notice, removed when the second has finished.
  const first = track(wait(60))
  const second = track(wait(120))
  await first
  assert.deepEqual(seen, [true])
  await second
  assert.deepEqual(seen, [true, false])

  // A request that fails still takes the notice away, and the error reaches the caller.
  const failing = track(new Promise((_, reject) => setTimeout(() => reject(new Error('down')), 60)))
  await assert.rejects(failing, /down/)
  assert.deepEqual(seen, [true, false, true, false])
})
