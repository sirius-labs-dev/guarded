// The rug alarm on the device: which tokens are watched, the alarms that came in, and the
// two backend calls. An installation is known to the backend by a random id and, when the
// device can receive pushes, its Expo push token; no wallet address is sent.

import { useStore } from '@nanostores/react'
import { computed } from 'nanostores'

import { persistentAtom } from '@/features/core/data-access/storage'
import { backendFetch } from '@/features/guard/data-access/backend'
import { type AlarmAlert, mergeAlerts, type WatchedToken, type WatchRequest } from '@/features/guard/util/watches'
import { hasFreeAlarmSlot } from '@/features/wallet/util/seeker'

const $installId = persistentAtom<string>('install-id', '')
const $watched = persistentAtom<WatchedToken[]>('watched-tokens', [])
const $alerts = persistentAtom<AlarmAlert[]>('alarm-alerts', [])
const $seenAt = persistentAtom<number>('alarm-seen-at', 0)

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** The random name this installation goes by at the backend. Made up once. */
export function installId(): string {
  let id = $installId.get()
  if (!id) {
    const bytes = new Uint8Array(24)
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes)
    } else {
      bytes.forEach((_, index) => (bytes[index] = Math.floor(Math.random() * 256)))
    }
    id = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('')
    $installId.set(id)
  }
  return id
}

export const hasInstallId = () => !!$installId.get()

export function useWatched() {
  return useStore($watched)
}

export function isWatched(mint: string) {
  return $watched.get().some((token) => token.mint === mint)
}

/**
 * Adds a token to the rug alarm. `alarmSlots` is how many this installation may watch
 * (more for a Seeker Genesis Token holder); a full list takes no more and returns false.
 */
export function watchToken(token: Omit<WatchedToken, 'addedAt'>, alarmSlots: number): boolean {
  const others = $watched.get().filter((item) => item.mint !== token.mint)
  if (!hasFreeAlarmSlot(others.length, alarmSlots)) {
    return false
  }
  $watched.set([{ ...token, addedAt: Date.now() }, ...others])
  return true
}

export function unwatchToken(mint: string) {
  $watched.set($watched.get().filter((item) => item.mint !== mint))
}

export function useAlerts() {
  return useStore($alerts)
}

const $unseen = computed([$alerts, $seenAt], (alerts, seenAt) => alerts.filter((alert) => alert.at > seenAt).length)

export function useUnseenAlerts() {
  return useStore($unseen)
}

export function markAlertsSeen() {
  const newest = $alerts.get()[0]?.at ?? 0
  if (newest > $seenAt.get()) {
    $seenAt.set(newest)
  }
}

export const clearAlerts = () => $alerts.set([])

/** Stores alarms from the backend and returns the ones that are new to this device. */
export function takeAlerts(incoming: AlarmAlert[]): AlarmAlert[] {
  const { all, fresh } = mergeAlerts($alerts.get(), incoming)
  if (fresh.length) {
    $alerts.set(all)
  }
  return fresh
}

export const newestAlertAt = () => $alerts.get()[0]?.at ?? 0

export interface AlarmRules {
  liquidityDropPct: number
  priceDropPct: number
  windowSec: number
}

/** `pushToken`, when the device has one, lets the backend send alarms while the app is closed. */
export const registerWatches = (watches: WatchRequest[], pushToken?: string | null) =>
  backendFetch<{ ok: boolean; watching: number; rules?: AlarmRules }>('/api/watch', {
    body: JSON.stringify({ id: installId(), watches, ...(pushToken ? { pushToken } : {}) }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  })

/** `registered: false` means the backend restarted and no longer knows this installation. */
export const fetchAlerts = (since: number) =>
  backendFetch<{ alerts: AlarmAlert[]; registered?: boolean }>(`/api/alerts?id=${installId()}&since=${since}`)
