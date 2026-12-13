import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { AppState, View } from 'react-native'

import { clearSharedText, readSharedText } from '@/features/guard/data-access/incoming-share'
import { parseTokenInput } from '@/features/guard/util/parse-token-input'
import { HOME_HREF, reportHref } from '@/features/guard/util/routes'
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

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
    return <View className="flex-1 bg-background" />
  }

  return (
    <View className="flex-1 justify-center gap-4 bg-background p-5">
      <ShellUiText variant="verdict">No token address found</ShellUiText>
      <ShellUiText tone="muted">
        What you shared has no Solana token address in it. Share the token page itself, or copy the address and paste
        it.
      </ShellUiText>
      <ShellUiText
        className="rounded-lg border border-border px-3 py-2.5"
        numberOfLines={4}
        selectable
        tone="muted"
        variant="data"
      >
        {shared}
      </ShellUiText>
      <ShellUiButton label="Paste an address" onPress={() => router.replace(HOME_HREF)} variant="primary" />
    </View>
  )
}
