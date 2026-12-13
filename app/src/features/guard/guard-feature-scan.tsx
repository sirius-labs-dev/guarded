import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { useRef, useState } from 'react'
import { Linking, Text, View } from 'react-native'

import { parseTokenInput } from '@/features/guard/util/parse-token-input'
import { reportHref } from '@/features/guard/util/routes'

/** Reads a token address from a QR code. The camera is only used on this screen. */
export function GuardFeatureScan() {
  const router = useRouter()
  const [permission, requestPermission] = useCameraPermissions()
  const [hint, setHint] = useState<string | null>(null)
  const done = useRef(false)

  if (!permission) {
    return <View className="flex-1 bg-black" />
  }

  if (!permission.granted) {
    return (
      <View className="flex-1 justify-center gap-4 bg-white p-6 dark:bg-black">
        <Text className="text-2xl font-bold text-neutral-900 dark:text-white">Camera access</Text>
        <Text className="text-base leading-6 text-neutral-600 dark:text-neutral-300">
          Guarded uses the camera only to read the QR code of a token address. Nothing is recorded or sent anywhere.
        </Text>
        {permission.canAskAgain ? (
          <Button onPress={() => void requestPermission()} size="lg">
            Allow the camera
          </Button>
        ) : (
          <Button onPress={() => void Linking.openSettings()} size="lg">
            Open settings
          </Button>
        )}
        <Button onPress={() => router.back()} variant="outline">
          Paste the address instead
        </Button>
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
        <View className="h-64 w-64 rounded-3xl border-4 border-white/90" />
      </View>
      <View className="absolute inset-x-0 bottom-0 gap-1 bg-black/70 p-6">
        <Text accessibilityLiveRegion="polite" className="text-center text-base font-semibold text-white">
          {hint ?? 'Point the camera at the QR code of a token address'}
        </Text>
        <Text className="text-center text-sm text-white/70">A link that contains the address works too.</Text>
      </View>
    </View>
  )
}
