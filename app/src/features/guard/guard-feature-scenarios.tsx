import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { ActivityIndicator, View } from 'react-native'

import { isReady, useScenarios } from '@/features/guard/data-access/judge'
import { reportHref } from '@/features/guard/util/routes'
import { ShellUiRow } from '@/features/shell/ui/shell-ui-row'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

/**
 * Judge mode: four prepared tokens, one tap each. Every one is a real token with real
 * CoinGecko data and a devnet mirror to buy; one passes and three are stopped on-chain.
 */
export function GuardFeatureScenarios() {
  const router = useRouter()
  const scenarios = useScenarios()
  const registry = scenarios.data

  return (
    <ShellUiSection className="gap-1" label="Try it: four prepared tokens">
      {scenarios.isLoading ? (
        <View className="items-start py-3">
          <ActivityIndicator color={palette.foreground} size="small" />
        </View>
      ) : !isReady(registry) ? (
        <ShellUiText className="py-2" selectable variant="small">
          {scenarios.isError
            ? `The prepared tokens could not be loaded. ${scenarios.error instanceof Error ? scenarios.error.message : ''}`
            : 'The backend has no prepared tokens yet.'}
        </ShellUiText>
      ) : (
        <View>
          {registry.scenarios.map((scenario, index) => {
            const passes = scenario.expect === 'pass'
            return (
              <ShellUiRow
                accessibilityLabel={`${scenario.title}: open the report for ${scenario.symbol}`}
                first={index === 0}
                key={scenario.id}
                leading={
                  <Ionicons
                    color={passes ? palette.success : palette.danger}
                    name={passes ? 'checkmark' : 'close'}
                    size={18}
                  />
                }
                onPress={() => router.push(reportHref(scenario.realMint))}
              >
                <ShellUiText className="font-ui-medium">{scenario.title}</ShellUiText>
                <ShellUiText variant="small">
                  {`${scenario.symbol} · ${passes ? 'the buy goes through' : 'the chain stops the buy'}`}
                </ShellUiText>
              </ShellUiRow>
            )
          })}
        </View>
      )}
    </ShellUiSection>
  )
}
