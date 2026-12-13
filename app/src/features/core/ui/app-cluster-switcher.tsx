import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { cn } from 'heroui-native/utils'
import { Pressable, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { ShellUiText, type ShellUiTextTone } from '@/features/shell/ui/shell-ui-text'

export function AppClusterSwitcher({
  onSelectCluster,
  selectedClusterId,
}: {
  onSelectCluster?: (clusterId: SolanaClusterId) => void
  selectedClusterId?: SolanaClusterId
}) {
  const { cluster: activeCluster, clusters, setCluster } = useAppCluster()
  const selectedId = selectedClusterId ?? activeCluster.id

  return (
    <View className="gap-2">
      {clusters.map((cluster) => {
        const isActive = activeCluster.id === cluster.id
        const isSelected = selectedId === cluster.id
        const status: { label: string; tone: ShellUiTextTone } = isActive
          ? { label: 'Active', tone: 'success' }
          : cluster.isEnabled
            ? { label: 'Ready', tone: 'muted' }
            : { label: 'Disabled', tone: 'warning' }

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            className={cn(
              'min-h-12 flex-row items-center justify-between gap-3 rounded-lg border px-4 py-3 active:opacity-70',
              isSelected ? 'border-foreground' : 'border-border',
            )}
            key={cluster.id}
            onPress={() => {
              onSelectCluster?.(cluster.id)
              if (cluster.isEnabled) {
                setCluster(cluster.id)
              }
            }}
          >
            <View className="flex-1 gap-0.5">
              <ShellUiText className="font-ui-medium">{cluster.label}</ShellUiText>
              <ShellUiText numberOfLines={1} tone="faint" variant="data">
                {cluster.url || 'No RPC URL configured.'}
              </ShellUiText>
            </View>
            <ShellUiText tone={status.tone} variant="label">
              {status.label}
            </ShellUiText>
          </Pressable>
        )
      })}
    </View>
  )
}
