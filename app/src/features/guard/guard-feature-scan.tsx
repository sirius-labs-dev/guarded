import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { Linking, View } from 'react-native'

import { parseTokenInput } from '@/features/guard/util/parse-token-input'
import { reportHref } from '@/features/guard/util/routes'
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

/** Reads a token address from a QR code. The camera is only used on this screen. */
export function GuardFeatureScan() {
  const router = useRouter()
  const [permission, requestPermission] = useCameraPermissions()
  const [hint, setHint] = useState<string | null>(null)
  const done = useRef(false)

  if (!permission) {
    return <View className="flex-1 bg-background" />
  }

  if (!permission.granted) {
    return (
      <View className="flex-1 justify-center gap-4 bg-background p-5">
        <ShellUiText variant="verdict">Camera access</ShellUiText>
        <ShellUiText tone="muted">
          Guarded uses the camera only to read the QR code of a token address. Nothing is recorded or sent anywhere.
        </ShellUiText>
        {permission.canAskAgain ? (
          <ShellUiButton label="Allow the camera" onPress={() => void requestPermission()} variant="primary" />
        ) : (
          <ShellUiButton label="Open settings" onPress={() => void Linking.openSettings()} variant="primary" />
        )}
        <ShellUiButton label="Paste the address instead" onPress={() => router.back()} />
      </View>
    )
  }

  return (
    <View className="flex-1 bg-black">
      <CameraView
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        facing="back"
        onBarcodeScanned={({ data }) => {
          if (done.current) {
            return
          }
          const address = parseTokenInput(data)
          if (!address) {
            setHint('That QR code has no Solana token address in it.')
            return
          }
          done.current = true
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined)
          router.replace(reportHref(address))
        }}
        style={{ flex: 1 }}
      />
      <View className="absolute inset-0 items-center justify-center" pointerEvents="none">
        <View className="h-64 w-64 rounded-2xl border-2 border-foreground" />
      </View>
      <View className="absolute inset-x-0 bottom-0 gap-1 bg-background/85 p-5">
        <ShellUiText accessibilityLiveRegion="polite" className="font-ui-medium text-center">
          {hint ?? 'Point the camera at the QR code of a token address'}
        </ShellUiText>
        <ShellUiText className="text-center" variant="small">
          A link that contains the address works too.
        </ShellUiText>
      </View>
    </View>
  )
}
