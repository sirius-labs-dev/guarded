import Ionicons from '@expo/vector-icons/Ionicons'
import { Account } from '@wallet-ui/react-native-kit'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useToast } from 'heroui-native/toast'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { ALARM_SLOTS } from '@/features/wallet/util/seeker'

const WALLET_DISCONNECT_TOAST_ID = 'wallet-disconnect-error'

export function WalletFeatureAccount({ account, disconnect }: { account: Account; disconnect: () => Promise<void> }) {
  const label = account.label ?? 'Mobile wallet'
  const { tintColor } = useTheme()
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
    <Card className="gap-2 p-5">
      <View className="flex-row items-center gap-2">
        <Ionicons color={tintColor} name="wallet-outline" size={22} />
        <Card.Title className="flex-1 text-xl font-bold">{seeker.domain ?? label}</Card.Title>
        <Pressable
          accessibilityLabel="Disconnect wallet"
          accessibilityRole="button"
          className="items-center justify-center rounded-full"
          disabled={isDisconnecting}
          onPress={() => void handleDisconnect()}
        >
          <Ionicons color={tintColor} name="power" size={18} />
        </Pressable>
      </View>
      <Card.Description className="leading-relaxed">
        {seeker.domain ? `${label} · ${ellipsify(account.address)}` : ellipsify(account.address)}
      </Card.Description>
      {seeker.badge ? (
        <View className="mt-1 gap-2">
          <Chip className="self-start" color="success" size="sm" variant="soft">
            {seeker.badge}
          </Chip>
          <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
            {`This wallet holds a Seeker Genesis Token, read on mainnet. The rug alarm watches up to ${seeker.alarmSlots} tokens for it instead of ${ALARM_SLOTS.standard}.`}
          </Text>
          {seeker.isPreview ? (
            <Text className="text-xs leading-4 text-amber-700 dark:text-amber-300">
              Debug preview: answered from a recorded mainnet mint, not read for this wallet.
            </Text>
          ) : null}
        </View>
      ) : null}
    </Card>
  )
}
