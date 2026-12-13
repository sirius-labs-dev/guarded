/**
 * Tells when a request has been waiting long enough to say so on screen. The backend runs
 * on free hosting that sleeps when nobody uses it, and its first answer after that takes
 * about a minute.
 *
 * `onChange(true)` fires when the first tracked request passes `delayMs`, `onChange(false)`
 * when the last such request has finished.
 */
export function slowTracker(delayMs: number, onChange: (slow: boolean) => void) {
  let slow = 0
  return function track<T>(work: Promise<T>): Promise<T> {
    let counted = false
    const timer = setTimeout(() => {
      counted = true
      slow += 1
      if (slow === 1) {
        onChange(true)
      }
    }, delayMs)
    return work.finally(() => {
      clearTimeout(timer)
      if (counted) {
        slow -= 1
        if (slow === 0) {
          onChange(false)
        }
      }
    })
  }
}
