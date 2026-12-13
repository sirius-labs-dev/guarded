import Ionicons from '@expo/vector-icons/Ionicons'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { GUARD_PROGRAM } from '@/features/guard/data-access/guard-program'
import { GuardUiAttribution } from '@/features/guard/ui/guard-ui-attribution'
import { GuardUiFact } from '@/features/guard/ui/guard-ui-fact'
import { shortAddress } from '@/features/guard/util/format'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiRow } from '@/features/shell/ui/shell-ui-row'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

import packageJson from '../../../package.json'

export function SettingsFeatureEntry() {
  const router = useRouter()
  const { cluster } = useAppCluster()
  const appName = Constants.expoConfig?.name ?? 'Guarded'
  // The app's own version (app.json), as built into the APK; package.json's is the template's placeholder.
  const appVersion = Constants.expoConfig?.version ?? packageJson.version

  return (
    <ShellUiPage>
      <ShellUiSection className="gap-1" first label="Network">
        <ShellUiRow
          accessibilityLabel="Cluster settings"
          first
          leading={<Ionicons color={palette.muted} name="server-outline" size={20} />}
          onPress={() => router.push('/settings/cluster')}
        >
          <ShellUiText className="font-ui-medium">{`Cluster · ${cluster.label}`}</ShellUiText>
          <ShellUiText variant="small">RPC and wallet authorization target.</ShellUiText>
        </ShellUiRow>
      </ShellUiSection>

      <ShellUiSection label="About">
        <GuardUiFact label="App" value={`${appName} v${appVersion}`} />
        <GuardUiFact label="Guard program, devnet" value={shortAddress(GUARD_PROGRAM, 6)} />
        <GuardUiAttribution text="Token data by CoinGecko API" />
      </ShellUiSection>
    </ShellUiPage>
  )
}
