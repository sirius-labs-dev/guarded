import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { useEffect, useState } from 'react'
import { AppState, Text, View } from 'react-native'

import { clearSharedText, readSharedText } from '@/features/guard/data-access/incoming-share'
import { parseTokenInput } from '@/features/guard/util/parse-token-input'
import { HOME_HREF, reportHref } from '@/features/guard/util/routes'

/**
 * Android opens this screen when someone picks Guarded in another app's Share sheet.
 * It takes the address out of what was shared and goes straight to the report.
 */
export function GuardFeatureShare() {
  const router = useRouter()
  const [shared, setShared] = useState(readSharedText)
  const address = parseTokenInput(shared)

  useEffect(() => {
    clearSharedText()
    if (address) {
      router.replace(reportHref(address))
    } else if (!shared) {
      // Opened with nothing to show (the share was already handled): leave quietly.
      if (router.canGoBack()) {
        router.back()
      } else {
        router.replace(HOME_HREF)
      }
    }
  }, [address, router, shared])

  // A second share can arrive while this screen is still showing the first one.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const next = state === 'active' ? readSharedText() : ''
      if (next) {
        setShared(next)
      }
    })
    return () => subscription.remove()
  }, [])

  if (address || !shared) {
    return <View className="flex-1 bg-white dark:bg-black" />
  }

  return (
    <View className="flex-1 justify-center gap-4 bg-white p-6 dark:bg-black">
      <Text className="text-2xl font-bold text-neutral-900 dark:text-white">No token address found</Text>
      <Text className="text-base leading-6 text-neutral-600 dark:text-neutral-300">
        What you shared has no Solana token address in it. Share the token page itself, or copy the address and paste
        it.
      </Text>
      <Text
        className="rounded-xl bg-neutral-100 p-3 text-sm text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
        numberOfLines={4}
      >
        {shared}
      </Text>
      <Button onPress={() => router.replace(HOME_HREF)} size="lg">
        Paste an address
      </Button>
    </View>
  )
}
