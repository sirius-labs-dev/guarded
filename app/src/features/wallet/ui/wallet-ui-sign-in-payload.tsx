import type { SignInPayload } from '@wallet-ui/react-native-kit'
import { View } from 'react-native'

import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

export function WalletUiSignInPayload({ data, label }: { data: SignInPayload; label: string }) {
  return (
    <View className="gap-2 rounded-lg border border-border p-3">
      <ShellUiText variant="label">{label}</ShellUiText>
      <ShellUiText selectable tone="muted" variant="data">
        {JSON.stringify(data, null, 2)}
      </ShellUiText>
    </View>
  )
}
