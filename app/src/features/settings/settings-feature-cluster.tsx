import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { useState } from 'react'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { AppClusterSwitcher } from '@/features/core/ui/app-cluster-switcher'
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiField } from '@/features/shell/ui/shell-ui-field'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'

export function SettingsFeatureCluster() {
  const { cluster, clusters, resetClusters, updateClusterUrl } = useAppCluster()
  const [selectedClusterId, setSelectedClusterId] = useState<SolanaClusterId>(cluster.id)
  const selectedCluster = clusters.find((item) => item.id === selectedClusterId) ?? clusters[0]
  const [draftUrls, setDraftUrls] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<string | null>(null)
  const url = selectedCluster ? (draftUrls[selectedCluster.id] ?? selectedCluster.url) : ''

  return (
    <ShellUiPage>
      <ShellUiSection first>
        <ShellUiText tone="muted">RPC and wallet authorization target.</ShellUiText>
        <AppClusterSwitcher
          onSelectCluster={(clusterId) => {
            setSelectedClusterId(clusterId)
            setStatus(null)
          }}
          selectedClusterId={selectedClusterId}
        />
      </ShellUiSection>

      {selectedCluster ? (
        <ShellUiSection label={`${selectedCluster.label} URL`}>
          <ShellUiText variant="small">Leave the URL empty to keep this cluster visible but disabled.</ShellUiText>
          <ShellUiField
            accessibilityLabel={`${selectedCluster.label} RPC URL`}
            keyboardType="url"
            onChangeText={(value) => {
              setDraftUrls((current) => ({
                ...current,
                [selectedCluster.id]: value,
              }))
            }}
            placeholder="RPC URL"
            value={url}
          />
          {status ? (
            <ShellUiText accessibilityLiveRegion="polite" selectable variant="small">
              {status}
            </ShellUiText>
          ) : null}
          <ShellUiButton
            label="Update URL"
            onPress={() => {
              try {
                updateClusterUrl(selectedCluster.id, url)
                setDraftUrls((current) => {
                  const next = { ...current }
                  delete next[selectedCluster.id]
                  return next
                })
                setStatus(`${selectedCluster.label} URL updated.`)
              } catch (error) {
                setStatus(error instanceof Error ? error.message : 'Unable to update cluster URL.')
              }
            }}
            variant="primary"
          />
          <ShellUiButton
            label="Reset to default"
            onPress={() => {
              resetClusters()
              setDraftUrls({})
              setStatus('Cluster settings reset to default.')
            }}
          />
        </ShellUiSection>
      ) : null}
    </ShellUiPage>
  )
}
