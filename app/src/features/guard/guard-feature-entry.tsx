import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import { usePathname, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Input } from 'heroui-native/input'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { useGuardMode } from '@/features/guard/data-access/guard-mode'
import { readSharedText } from '@/features/guard/data-access/incoming-share'
import { useRecentTokens } from '@/features/guard/data-access/recent-tokens'
import { GuardFeatureScenarios } from '@/features/guard/guard-feature-scenarios'
import { GuardUiModeBanner } from '@/features/guard/ui/guard-ui-mode-banner'
import { GuardUiTokenAvatar } from '@/features/guard/ui/guard-ui-token-avatar'
import { shortAddress } from '@/features/guard/util/format'
import { parseTokenInput } from '@/features/guard/util/parse-token-input'
import { reportHref, SCAN_HREF, SHARE_HREF } from '@/features/guard/util/routes'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

const NO_ADDRESS = 'There is no Solana token address in that. Paste the address itself, or a link that contains it.'

/** Where a token comes in: pasted, scanned, or shared from another app. */
export function GuardFeatureEntry() {
  const router = useRouter()
  const { mutedColor, tintColor } = useTheme()
  const recent = useRecentTokens()
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const pathname = usePathname()
  const mode = useGuardMode()

  // Android normally opens the share screen itself. If the app was started by a share and
  // landed here instead, pick the shared text up now.
  useEffect(() => {
    if (pathname === '/' && readSharedText()) {
      router.push(SHARE_HREF)
    }
    // Only when this screen first appears: later shares arrive through Android's own link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function check(input: string) {
    const address = parseTokenInput(input)
    if (!address) {
      setProblem(input.trim() ? NO_ADDRESS : 'Paste a token address first.')
      return
    }
    setProblem(null)
    setText('')
    router.push(reportHref(address))
  }

  async function paste() {
    const clip = await Clipboard.getStringAsync().catch(() => '')
    if (!clip.trim()) {
      setProblem('The clipboard is empty.')
      return
    }
    if (parseTokenInput(clip)) {
      check(clip)
    } else {
      setText(clip.slice(0, 200))
      setProblem(NO_ADDRESS)
    }
  }

  return (
    <ShellUiPage>
      <View className="gap-2 pt-2">
        <Text className="text-3xl font-bold leading-9 text-neutral-900 dark:text-white">
          Check a token before you buy it
        </Text>
        <Text className="text-base leading-6 text-neutral-600 dark:text-neutral-300">
          Guarded reads the token&apos;s risk from CoinGecko, then makes the buy itself obey your rules on-chain. If the
          trade is unsafe, the whole transaction is undone.
        </Text>
      </View>

      <Card className="gap-4 p-5">
        <Card.Title className="text-lg font-bold">Token address</Card.Title>
        <Input
          accessibilityLabel="Token address or link"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(value) => {
            setText(value)
            setProblem(null)
          }}
          onSubmitEditing={() => check(text)}
          placeholder="Paste an address or a link"
          returnKeyType="search"
          value={text}
        />
        {problem ? (
          <Text accessibilityLiveRegion="polite" className="text-sm leading-5 text-red-600 dark:text-red-400">
            {problem}
          </Text>
        ) : null}
        <Button onPress={() => check(text)} size="lg">
          Check this token
        </Button>
        <View className="flex-row gap-3">
          <Button className="flex-1" onPress={() => void paste()} variant="outline">
            <Ionicons color={tintColor} name="clipboard-outline" size={18} />
            <Button.Label>Paste</Button.Label>
          </Button>
          <Button className="flex-1" onPress={() => router.push(SCAN_HREF)} variant="outline">
            <Ionicons color={tintColor} name="qr-code-outline" size={18} />
            <Button.Label>Scan QR</Button.Label>
          </Button>
        </View>
        <View className="flex-row gap-2">
          <Ionicons color={mutedColor} name="share-social-outline" size={18} style={{ marginTop: 1 }} />
          <Text className="flex-1 text-sm leading-5 text-neutral-600 dark:text-neutral-300">
            Faster: in any app or browser, tap Share and choose Guarded. The report opens straight away.
          </Text>
        </View>
      </Card>

      {mode === 'judge' ? <GuardFeatureScenarios /> : null}

      {recent.length ? (
        <View className="gap-2">
          <Text className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            Recently checked
          </Text>
          <Card className="px-4 py-1">
            {recent.map((token, index) => (
              <Pressable
                accessibilityLabel={`Open the report for ${token.symbol ?? token.mint}`}
                accessibilityRole="button"
                className={
                  index
                    ? 'flex-row items-center gap-3 border-t border-neutral-200 py-3 dark:border-neutral-800'
                    : 'flex-row items-center gap-3 py-3'
                }
                key={token.mint}
                onPress={() => router.push(reportHref(token.mint))}
              >
                <GuardUiTokenAvatar imageUrl={token.imageUrl} size={36} symbol={token.symbol} />
                <View className="flex-1">
                  <Text className="text-base font-semibold text-neutral-900 dark:text-white" numberOfLines={1}>
                    {token.symbol ?? 'Unknown token'}
                    {token.name ? (
                      <Text className="font-normal text-neutral-500 dark:text-neutral-400">{`  ${token.name}`}</Text>
                    ) : null}
                  </Text>
                  <Text className="text-sm text-neutral-500 dark:text-neutral-400">{shortAddress(token.mint, 6)}</Text>
                </View>
                <Ionicons color={mutedColor} name="chevron-forward" size={18} />
              </Pressable>
            ))}
          </Card>
        </View>
      ) : null}

      <GuardUiModeBanner switchable />
    </ShellUiPage>
  )
}
