import { Text, View } from 'react-native'

/** One labelled figure. */
export function GuardUiFact({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-4">
      <Text className="text-sm text-neutral-500 dark:text-neutral-400">{label}</Text>
      <Text className="flex-1 text-right text-sm font-medium text-neutral-900 dark:text-white" selectable>
        {value}
      </Text>
    </View>
  )
}
