import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'

import { BACKEND_URL } from '@/features/core/config'
import { slowTracker } from '@/features/guard/util/slow-requests'

export class BackendError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

/** A sleeping free host needs about a minute for its first answer; wait that long before giving up. */
const TIMEOUT_MS = 75_000
/** After this long without an answer the app says the server is waking up. */
const SLOW_MS = 4_000

const $waking = atom(false)
const track = slowTracker(SLOW_MS, (slow) => $waking.set(slow))

/** True while a request to the backend has been waiting for more than a few seconds. */
export function useBackendWaking() {
  return useStore($waking)
}

/** Calls the Guarded backend. Errors carry the backend's own sentence when it sent one. */
export async function backendFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await track(fetch(BACKEND_URL + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }))
  } catch {
    throw new BackendError(0, `Could not reach the Guarded backend at ${BACKEND_URL}.`)
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new BackendError(response.status, body?.error ?? `The backend answered ${response.status}.`)
  }
  return body as T
}
