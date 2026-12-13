import Ionicons from '@expo/vector-icons/Ionicons'
import type { Lamports } from '@solana/kit'
import { Account } from '@wallet-ui/react-native-kit'
import { Pressable, View } from 'react-native'

import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { formatError } from './util/format-error'
import { WalletUiStatusAlert } from './ui/wallet-ui-status-alert'

export const LAMPORTS_PER_SOL = 1_000_000_000n
function formatLamports(lamports: Lamports) {
  const fractional = lamports % LAMPORTS_PER_SOL
  const whole = lamports / LAMPORTS_PER_SOL

  if (fractional === 0n) {
    return `${whole.toLocaleString()} SOL`
  }

  const fractionalDisplay = fractional.toString().padStart(9, '0').replace(/0+$/, '')
  return `${whole.toLocaleString()}.${fractionalDisplay} SOL`
}

export function WalletFeatureBalance({ account }: { account: Account }) {
  const balance = useGetBalance(account.address)
  const value = balance.data?.value
  const balanceText = value !== undefined ? formatLamports(value) : balance.isError ? 'Unable to load' : 'Loading...'
  // A failed refetch keeps the last value, so say so rather than passing it off as current.
  const isStale = value !== undefined && balance.isError

  return (
    <ShellUiSection>
      <View className="flex-row items-center justify-between gap-3">
        <ShellUiText variant="label">Balance</ShellUiText>
        <Pressable
          accessibilityLabel="Refresh balance"
          accessibilityRole="button"
          className="active:opacity-60"
          disabled={balance.isFetching}
          hitSlop={12}
          onPress={() => void balance.refetch()}
        >
          <Ionicons color={palette.muted} name={balance.isFetching ? 'sync-outline' : 'refresh-outline'} size={18} />
        </Pressable>
      </View>
      <ShellUiText selectable variant="figure">
        {balanceText}
      </ShellUiText>
      {isStale ? <ShellUiText variant="small">Last known value; refresh failed</ShellUiText> : null}
      {balance.isError ? (
        <WalletUiStatusAlert description={formatError(balance.error)} status="danger" title="Balance error" />
      ) : null}
    </ShellUiSection>
  )
}
