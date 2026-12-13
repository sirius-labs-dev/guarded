import { atom, type WritableAtom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

/** Small values the app keeps on the device (mode, recent tokens, alarm ids). Nothing secret. */
export const storage = createMMKV({ id: 'guarded-app' })

/** An atom whose value survives restarts. */
export function persistentAtom<T>(key: string, initial: T): WritableAtom<T> {
  let value = initial
  try {
    const stored = storage.getString(key)
    if (stored !== undefined) {
      value = JSON.parse(stored) as T
    }
  } catch {
    // a value that cannot be read is replaced by the default
  }
  const $atom = atom<T>(value)
  $atom.listen((next) => storage.set(key, JSON.stringify(next)))
  return $atom
}
