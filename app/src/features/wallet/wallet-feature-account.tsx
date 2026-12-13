import Ionicons from '@expo/vector-icons/Ionicons'
import { Account } from '@wallet-ui/react-native-kit'
import { useToast } from 'heroui-native/toast'
import { useState } from 'react'
import { Pressable, View } from 'react-native'

import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'
import { ShellUiTag } from '@/features/shell/ui/shell-ui-tag'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { ALARM_SLOTS } from '@/features/wallet/util/seeker'

const WALLET_DISCONNECT_TOAST_ID = 'wallet-disconnect-error'

export function WalletFeatureAccount({ account, disconnect }: { account: Account; disconnect: () => Promise<void> }) {
  const label = account.label ?? 'Mobile wallet'
  const { toast } = useToast()
  const [isDisconnecting, setIsDisconnecting] = useState(false)
  const seeker = useSeeker()

  async function handleDisconnect() {
    if (isDisconnecting) {
      return
    }

    setIsDisconnecting(true)
    try {
      toast.hide(WALLET_DISCONNECT_TOAST_ID)
      await disconnect()
    } catch (error) {
      toast.show({
        description: formatError(error),
        id: WALLET_DISCONNECT_TOAST_ID,
        label: 'Could not disconnect wallet',
        placement: 'bottom',
        variant: 'danger',
      })
    } finally {
      setIsDisconnecting(false)
    }
  }

  return (
    <View className="gap-3 pt-2">
      <View className="flex-row items-center gap-3">
        <View className="flex-1 gap-1">
          <ShellUiText variant="label">Connected wallet</ShellUiText>
          <ShellUiText selectable variant="verdict">
            {seeker.domain ?? label}
          </ShellUiText>
          <ShellUiText selectable tone="muted" variant="data">
            {seeker.domain ? `${label} · ${ellipsify(account.address)}` : ellipsify(account.address)}
          </ShellUiText>
        </View>
        <Pressable
          accessibilityLabel="Disconnect wallet"
          accessibilityRole="button"
          className="h-11 w-11 items-center justify-center rounded-lg border border-separator active:opacity-60"
          disabled={isDisconnecting}
          onPress={() => void handleDisconnect()}
        >
          <Ionicons color={palette.foreground} name="power-outline" size={18} />
        </Pressable>
      </View>
      {seeker.badge ? (
        <View className="gap-2 pt-1">
          <ShellUiTag label={seeker.badge} tone="success" />
          <ShellUiText variant="small">
            {`This wallet holds a Seeker Genesis Token, read on mainnet. The rug alarm watches up to ${seeker.alarmSlots} tokens for it instead of ${ALARM_SLOTS.standard}.`}
          </ShellUiText>
          {seeker.isPreview ? (
            <ShellUiNote tone="warning">
              Debug preview: answered from a recorded mainnet mint, not read for this wallet.
            </ShellUiNote>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
