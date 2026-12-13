import { BACKEND_URL } from '@/features/core/config'

export class BackendError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Calls the Guarded backend. Errors carry the backend's own sentence when it sent one. */
export async function backendFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(BACKEND_URL + path, { ...init, signal: AbortSignal.timeout(15_000) })
  } catch {
    throw new BackendError(0, `Could not reach the Guarded backend at ${BACKEND_URL}.`)
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new BackendError(response.status, body?.error ?? `The backend answered ${response.status}.`)
  }
  return body as T
}
