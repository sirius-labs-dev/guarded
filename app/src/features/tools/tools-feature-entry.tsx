import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import type { ComponentProps } from 'react'

import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiRow } from '@/features/shell/ui/shell-ui-row'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

type ToolIcon = ComponentProps<typeof Ionicons>['name']
type ToolItem = {
  description: string
  href: `/tools/${string}`
  icon: ToolIcon
  id: string
  summary: string
  title: string
}

const toolItems = [
  {
    description: 'Run the example wallet requests for signing in, signing messages, and sending transactions.',
    href: '/tools/wallet-actions',
    icon: 'wallet-outline',
    id: 'wallet-actions',
    summary: 'Wallet examples for signing in, signing messages, and sending transactions.',
    title: 'Wallet actions',
  },
] as const satisfies readonly ToolItem[]

export function ToolsFeatureEntry() {
  const router = useRouter()

  return (
    <ShellUiPage>
      <ShellUiSection className="gap-1" first label="Developer tools">
        {toolItems.map((item, index) => (
          <ShellUiRow
            accessibilityLabel={item.title}
            first={index === 0}
            key={item.id}
            leading={<Ionicons color={palette.muted} name={item.icon} size={20} />}
            onPress={() => router.push(item.href)}
          >
            <ShellUiText className="font-ui-medium">{item.title}</ShellUiText>
            <ShellUiText variant="small">{item.description}</ShellUiText>
          </ShellUiRow>
        ))}
      </ShellUiSection>
    </ShellUiPage>
  )
}
