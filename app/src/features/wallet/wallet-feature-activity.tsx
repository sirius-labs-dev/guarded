import Ionicons from '@expo/vector-icons/Ionicons'
import { getExplorerUrl, useMobileWallet } from '@wallet-ui/react-native-kit'
import type { Account } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { Pressable, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiText, type ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'
import { useGetTransactionSignatures } from '@/features/wallet/data-access/use-get-transaction-signatures'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'

type WalletActivityGroup = {
  dateKey: string
  title: string
  transactions: WalletActivityTransaction[]
}

type WalletActivityTransaction = NonNullable<ReturnType<typeof useGetTransactionSignatures>['data']>[number]

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
})

function formatDate(blockTime: WalletActivityTransaction['blockTime']) {
  if (blockTime === null) {
    return 'Unknown date'
  }

  return dateFormatter.format(new Date(Number(blockTime) * 1000))
}

function formatTime(blockTime: WalletActivityTransaction['blockTime']) {
  if (blockTime === null) {
    return 'Time unavailable'
  }

  return timeFormatter.format(new Date(Number(blockTime) * 1000))
}

function getDateKey(blockTime: WalletActivityTransaction['blockTime']) {
  if (blockTime === null) {
    return 'unknown'
  }

  return new Date(Number(blockTime) * 1000).toISOString().slice(0, 10)
}

function groupTransactionsByDate(transactions: readonly WalletActivityTransaction[]) {
  return transactions.reduce<WalletActivityGroup[]>((groups, transaction) => {
    const dateKey = getDateKey(transaction.blockTime)
    const lastGroup = groups[groups.length - 1]

    if (lastGroup?.dateKey === dateKey) {
      lastGroup.transactions.push(transaction)
      return groups
    }

    groups.push({
      dateKey,
      title: formatDate(transaction.blockTime),
      transactions: [transaction],
    })
    return groups
  }, [])
}

function getTransactionStatus(transaction: WalletActivityTransaction): { label: string; tone: ShellUiTextTone } {
  if (transaction.err) {
    return { label: 'Failed', tone: 'danger' }
  }

  if (transaction.confirmationStatus === 'finalized') {
    return { label: 'Success', tone: 'success' }
  }

  return { label: transaction.confirmationStatus === 'confirmed' ? 'Confirmed' : 'Pending', tone: 'muted' }
}

export function WalletFeatureActivity() {
  const wallet = useMobileWallet()
  const { account, connect } = wallet

  return (
    <ShellUiPage>
      {account ? <WalletFeatureActivityList account={account} /> : <WalletUiConnectButton connect={connect} />}
    </ShellUiPage>
  )
}

function WalletFeatureActivityList({ account }: { account: Account }) {
  const { cluster } = useAppCluster()
  const activity = useGetTransactionSignatures(account.address)
  const transactions = activity.data
  const groups = groupTransactionsByDate(transactions ?? [])
  // A failed refetch keeps the last list, so say so rather than passing it off as current.
  const isStale = transactions !== undefined && activity.isError

  return (
    <>
      <View className="gap-3">
        <View className="flex-row items-center justify-between gap-3">
          <ShellUiText className="flex-1" tone="muted">
            {`Latest confirmed transactions on ${cluster.label}.`}
          </ShellUiText>
          <Pressable
            accessibilityLabel="Refresh activity"
            accessibilityRole="button"
            className="active:opacity-60"
            disabled={activity.isFetching}
            hitSlop={12}
            onPress={() => void activity.refetch()}
          >
            <Ionicons color={palette.muted} name={activity.isFetching ? 'sync-outline' : 'refresh-outline'} size={18} />
          </Pressable>
        </View>
        {activity.isError ? (
          <WalletUiStatusAlert description={formatError(activity.error)} status="danger" title="Activity error" />
        ) : null}
      </View>

      {activity.isLoading ? (
        <ShellUiText variant="small">Loading activity…</ShellUiText>
      ) : transactions === undefined ? (
        // Without this branch a failed read falls through to the empty state and claims there is
        // no activity, which is indistinguishable from a genuinely empty history.
        <ShellUiText variant="small">Unable to load activity.</ShellUiText>
      ) : groups.length ? (
        <>
          {isStale ? <ShellUiText variant="small">Last known activity; refresh failed</ShellUiText> : null}
          {groups.map((group) => (
            <View className="gap-1 border-t border-border pt-5" key={group.dateKey}>
              <ShellUiText variant="label">{group.title}</ShellUiText>
              <View>
                {group.transactions.map((transaction, index) => {
                  const explorerUrl = getExplorerUrl({
                    network: {
                      id: cluster.id,
                      url: cluster.url,
                    },
                    path: `/tx/${transaction.signature}`,
                    provider: 'solana',
                  })
                  const transactionStatus = getTransactionStatus(transaction)

                  return (
                    <Pressable
                      accessibilityHint="Opens this transaction in Solana Explorer."
                      accessibilityLabel={`Open transaction ${transaction.signature}`}
                      accessibilityRole="link"
                      className={
                        index ? 'gap-1 border-t border-border py-3 active:opacity-60' : 'gap-1 py-3 active:opacity-60'
                      }
                      key={transaction.signature}
                      onPress={() => void Linking.openURL(explorerUrl)}
                    >
                      <View className="flex-row items-center justify-between gap-3">
                        <View className="flex-1 flex-row items-center gap-2">
                          <ShellUiText className="font-data-medium" variant="data">
                            {ellipsify(transaction.signature)}
                          </ShellUiText>
                          <Ionicons color={palette.faint} name="open-outline" size={14} />
                        </View>
                        <ShellUiText tone={transactionStatus.tone} variant="label">
                          {transactionStatus.label}
                        </ShellUiText>
                      </View>
                      <View className="flex-row items-center justify-between gap-3">
                        <ShellUiText className="flex-1" tone="faint" variant="data">
                          {`Slot ${transaction.slot.toLocaleString()}`}
                        </ShellUiText>
                        <ShellUiText tone="faint" variant="data">
                          {formatTime(transaction.blockTime)}
                        </ShellUiText>
                      </View>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          ))}
        </>
      ) : (
        <ShellUiText variant="small">No recent activity found.</ShellUiText>
      )}
    </>
  )
}
