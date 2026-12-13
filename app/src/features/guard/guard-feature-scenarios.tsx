import Ionicons from '@expo/vector-icons/Ionicons'
import { useRouter } from 'expo-router'
import { Card } from 'heroui-native/card'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'

import { isReady, useScenarios } from '@/features/guard/data-access/judge'
import { reportHref } from '@/features/guard/util/routes'
import { useTheme } from '@/features/shell/data-access/use-theme'

/**
 * Judge mode: four prepared tokens, one tap each. Every one is a real token with real
 * CoinGecko data and a devnet mirror to buy; one passes and three are stopped on-chain.
 */
export function GuardFeatureScenarios() {
  const router = useRouter()
  const { mutedColor, tintColor } = useTheme()
  const scenarios = useScenarios()
  const registry = scenarios.data

  return (
    <View className="gap-2">
      <Text className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
        Try it: four prepared tokens
      </Text>
      {scenarios.isLoading ? (
        <Card className="items-center p-5">
          <ActivityIndicator color={tintColor} />
        </Card>
      ) : !isReady(registry) ? (
        <Card className="p-5">
          <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
            {scenarios.isError
              ? `The prepared tokens could not be loaded. ${scenarios.error instanceof Error ? scenarios.error.message : ''}`
              : 'The backend has no prepared tokens yet.'}
          </Text>
        </Card>
      ) : (
        <Card className="px-4 py-1">
          {registry.scenarios.map((scenario, index) => {
            const passes = scenario.expect === 'pass'
            return (
              <Pressable
                accessibilityLabel={`${scenario.title}: open the report for ${scenario.symbol}`}
                accessibilityRole="button"
                className={
                  index
                    ? 'flex-row items-center gap-3 border-t border-neutral-200 py-3 dark:border-neutral-800'
                    : 'flex-row items-center gap-3 py-3'
                }
                key={scenario.id}
                onPress={() => router.push(reportHref(scenario.realMint))}
              >
                <View
                  className={
                    passes
                      ? 'h-10 w-10 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950'
                      : 'h-10 w-10 items-center justify-center rounded-full bg-red-100 dark:bg-red-950'
                  }
                >
                  <Ionicons
                    color={passes ? '#059669' : '#DC2626'}
                    name={passes ? 'shield-checkmark' : 'hand-left'}
                    size={20}
                  />
                </View>
                <View className="flex-1 gap-0.5">
                  <Text className="text-base font-semibold text-neutral-900 dark:text-white">{scenario.title}</Text>
                  <Text className="text-sm text-neutral-500 dark:text-neutral-400">
                    {`${scenario.symbol} · ${passes ? 'the buy goes through' : 'the chain stops the buy'}`}
                  </Text>
                </View>
                <Ionicons color={mutedColor} name="chevron-forward" size={18} />
              </Pressable>
            )
          })}
        </Card>
      )}
    </View>
  )
}
