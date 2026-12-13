import { Stack } from 'expo-router/stack'

import { ClusterUiSelect } from '@/features/cluster/ui/cluster-ui-select'
import { useTheme } from '@/features/shell/data-access/use-theme'

export default function WalletLayout() {
  const { navigationHeaderOptions } = useTheme()

  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen
        name="index"
        options={{
          headerRight: () => <ClusterUiSelect contentWidth={280} triggerClassName="min-w-36 rounded-xl px-3 py-2" />,
          title: 'Wallet',
        }}
      />
      <Stack.Screen
        name="activity"
        options={{
          headerRight: () => <ClusterUiSelect contentWidth={280} triggerClassName="min-w-36 rounded-xl px-3 py-2" />,
          title: 'Activity',
        }}
      />
    </Stack>
  )
}
