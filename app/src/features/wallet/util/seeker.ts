// What a Seeker Genesis Token changes in Guarded, and how a wallet is named on screen.
// Nothing here talks to the chain: these are the decisions, given what was read.

/** How many tokens one installation can ask the rug alarm to watch. */
export const ALARM_SLOTS = { seeker: 25, standard: 10 } as const

// Read from the chain on the phone, without a signed sign-in: it says what the wallet holds,
// not that the device was verified.
export const SEEKER_BADGE = 'Seeker Genesis Token'

export type SeekerRead = {
  /** The wallet's primary .skr name; null when it has none, undefined while unknown. */
  domain?: string | null
  /** Whether the wallet holds a Seeker Genesis Token; undefined while unknown or unreadable. */
  hasToken?: boolean
}

export type SeekerView = {
  alarmSlots: number
  /** The badge to show, or null. */
  badge: string | null
  domain: string | null
  verified: boolean
}

/**
 * Only a clear yes from the chain counts. A wallet that is not connected, a read that is
 * still running and a read that failed all look the same: no badge, the standard allowance.
 */
export function seekerView({ domain, hasToken }: SeekerRead): SeekerView {
  const verified = hasToken === true
  return {
    alarmSlots: verified ? ALARM_SLOTS.seeker : ALARM_SLOTS.standard,
    badge: verified ? SEEKER_BADGE : null,
    domain: domain || null,
    verified,
  }
}

/** A wallet's .skr name when it has one, otherwise its address shortened. */
export function walletName(address: string, domain?: string | null, size = 4): string {
  return domain || `${address.slice(0, size)}…${address.slice(-size)}`
}

/** Whether one more token fits. Tokens bought through the guard are watched anyway and use no slot. */
export function hasFreeAlarmSlot(watchedCount: number, alarmSlots: number): boolean {
  return watchedCount < alarmSlots
}

export function alarmSlotsLine(watchedCount: number, alarmSlots: number): string {
  return `${Math.min(watchedCount, alarmSlots)} of ${alarmSlots} alarm slots in use`
}
