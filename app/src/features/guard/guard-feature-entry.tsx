import * as Clipboard from 'expo-clipboard'
import { usePathname, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { View } from 'react-native'

import { useGuardMode } from '@/features/guard/data-access/guard-mode'
import { readSharedText } from '@/features/guard/data-access/incoming-share'
import { useRecentTokens } from '@/features/guard/data-access/recent-tokens'
import { GuardFeatureScenarios } from '@/features/guard/guard-feature-scenarios'
import { GuardUiModeBanner } from '@/features/guard/ui/guard-ui-mode-banner'
import { GuardUiTokenAvatar } from '@/features/guard/ui/guard-ui-token-avatar'
import { shortAddress } from '@/features/guard/util/format'
import { parseTokenInput } from '@/features/guard/util/parse-token-input'
import { reportHref, SCAN_HREF, SHARE_HREF } from '@/features/guard/util/routes'
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiField } from '@/features/shell/ui/shell-ui-field'
import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiRow } from '@/features/shell/ui/shell-ui-row'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

const NO_ADDRESS = 'There is no Solana token address in that. Paste the address itself, or a link that contains it.'

/** Where a token comes in: pasted, scanned, or shared from another app. */
export function GuardFeatureEntry() {
  const router = useRouter()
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
      <View className="gap-3 pt-2">
        <ShellUiText variant="verdict">{'Check a token\nbefore you buy it'}</ShellUiText>
        <ShellUiText tone="muted">
          Guarded reads the token&apos;s risk from CoinGecko, then makes the buy itself obey your rules on-chain. If the
          trade is unsafe, the whole transaction is undone.
        </ShellUiText>
      </View>

      <View className="gap-3">
        <ShellUiField
          accessibilityLabel="Token address or link"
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
          <ShellUiText accessibilityLiveRegion="polite" tone="danger" variant="small">
            {problem}
          </ShellUiText>
        ) : null}
        <ShellUiButton label="Check this token" onPress={() => check(text)} variant="primary" />
        <View className="flex-row gap-3">
          <ShellUiButton grow icon="clipboard-outline" label="Paste" onPress={() => void paste()} />
          <ShellUiButton grow icon="qr-code-outline" label="Scan QR" onPress={() => router.push(SCAN_HREF)} />
        </View>
        <View className="pt-1">
          <ShellUiNote icon="share-social-outline">
            Faster: in any app or browser, tap Share and choose Guarded. The report opens straight away.
          </ShellUiNote>
        </View>
      </View>

      {mode === 'judge' ? <GuardFeatureScenarios /> : null}

      {recent.length ? (
        <ShellUiSection className="gap-1" label="Recently checked">
          <View>
            {recent.map((token, index) => (
              <ShellUiRow
                accessibilityLabel={`Open the report for ${token.symbol ?? token.mint}`}
                first={index === 0}
                key={token.mint}
                leading={<GuardUiTokenAvatar imageUrl={token.imageUrl} size={32} symbol={token.symbol} />}
                onPress={() => router.push(reportHref(token.mint))}
              >
                <ShellUiText className="font-ui-medium" numberOfLines={1}>
                  {token.symbol ?? 'Unknown token'}
                  {token.name ? <ShellUiText tone="muted">{`  ${token.name}`}</ShellUiText> : null}
                </ShellUiText>
                <ShellUiText tone="faint" variant="data">
                  {shortAddress(token.mint, 6)}
                </ShellUiText>
              </ShellUiRow>
            ))}
          </View>
        </ShellUiSection>
      ) : null}

      <GuardUiModeBanner switchable />
    </ShellUiPage>
  )
}
