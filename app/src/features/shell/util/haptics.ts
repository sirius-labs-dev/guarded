import * as Haptics from 'expo-haptics'

// A haptic is never the only feedback: it may be off, or missing on the device.
const quiet = () => undefined
const android = process.env.EXPO_OS === 'android'

/** The chain refused a trade. Fired once, as the seal lands. */
export function hapticRefused() {
  void (
    android
      ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Reject)
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
  ).catch(quiet)
}

/** The chain accepted a trade. */
export function hapticPassed() {
  void (
    android
      ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm)
      : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
  ).catch(quiet)
}
