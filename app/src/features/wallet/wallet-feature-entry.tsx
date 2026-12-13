import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { View } from 'react-native'

import { ClusterUiSelect } from '@/features/cluster/ui/cluster-ui-select'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { WalletFeatureConnected } from '@/features/wallet/wallet-feature-connected'

export function WalletFeatureEntry() {
  const wallet = useMobileWallet()
  const { account, connect } = wallet

  return (
    <ShellUiPage>
      {account ? (
        <WalletFeatureConnected account={account} wallet={wallet} />
      ) : (
        <View className="gap-4 pt-2">
          <ShellUiText variant="verdict">No wallet connected</ShellUiText>
          <ShellUiText tone="muted">
            Guarded signs through your own wallet app with Mobile Wallet Adapter. It never sees your keys, and it asks
            for a signature only when you send a guarded trade or save your rules.
          </ShellUiText>
          <WalletUiConnectButton connect={connect} />
        </View>
      )}

      <ShellUiSection label="Network">
        <ClusterUiSelect />
      </ShellUiSection>
    </ShellUiPage>
  )
}
