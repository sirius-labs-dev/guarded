import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing'

/** The text Android handed over from another app's Share sheet, or '' when there is none. */
export function readSharedText() {
  try {
    return getSharedPayloads()
      .map((payload) => payload.value)
      .join('\n')
      .trim()
  } catch {
    return ''
  }
}

export function clearSharedText() {
  try {
    clearSharedPayloads()
  } catch {
    // nothing to clear
  }
}
