import type Ionicons from '@expo/vector-icons/Ionicons'
import { Stack } from 'expo-router/stack'
import type { ComponentProps } from 'react'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle } from '@/features/shell/ui/shell-ui-page-header'

function HeaderTitle({ icon, title }: { icon: ComponentProps<typeof Ionicons>['name']; title: string }) {
  const { foregroundColor, tintColor } = useTheme()
  return <ShellUiHeaderTitle foregroundColor={foregroundColor} icon={icon} tintColor={tintColor} title={title} />
}

// A report opened from outside (Share sheet, link) still has the entry screen underneath it.
export const unstable_settings = { anchor: 'index' }

export default function GuardLayout() {
  const { navigationHeaderOptions } = useTheme()

  return (
    <Stack screenOptions={{ gestureEnabled: true, ...navigationHeaderOptions }}>
      <Stack.Screen
        name="index"
        options={{
          headerTitle: () => <HeaderTitle icon="shield-checkmark-outline" title="Guarded" />,
          title: 'Guarded',
        }}
      />
      <Stack.Screen
        name="scan"
        options={{ headerTitle: () => <HeaderTitle icon="qr-code-outline" title="Scan a QR code" />, title: 'Scan' }}
      />
      <Stack.Screen
        name="report/[mint]"
        options={{
          headerTitle: () => <HeaderTitle icon="document-text-outline" title="Risk report" />,
          title: 'Risk report',
        }}
      />
      <Stack.Screen
        name="buy/[mint]"
        options={{
          headerTitle: () => <HeaderTitle icon="shield-checkmark-outline" title="Guarded buy" />,
          title: 'Guarded buy',
        }}
      />
      <Stack.Screen
        name="sell/[mint]"
        options={{ headerTitle: () => <HeaderTitle icon="exit-outline" title="Guarded exit" />, title: 'Guarded exit' }}
      />
      <Stack.Screen
        name="result/[signature]"
        options={{ headerTitle: () => <HeaderTitle icon="receipt-outline" title="Result" />, title: 'Result' }}
      />
      <Stack.Screen
        name="expo-sharing"
        options={{
          headerTitle: () => <HeaderTitle icon="shield-checkmark-outline" title="Guarded" />,
          title: 'Guarded',
        }}
      />
    </Stack>
  )
}
