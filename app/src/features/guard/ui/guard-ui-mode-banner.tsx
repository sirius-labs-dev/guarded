import Ionicons from '@expo/vector-icons/Ionicons'
import { cn } from 'heroui-native/utils'
import { Pressable, Text, View } from 'react-native'

import { type GuardMode, setGuardMode, useGuardMode } from '@/features/guard/data-access/guard-mode'

const MODES: { label: string; mode: GuardMode }[] = [
  { label: 'Judge mode', mode: 'judge' },
  { label: 'Mainnet', mode: 'mainnet' },
]

const EXPLAIN: Record<GuardMode, string> = {
  judge:
    'Judge mode: devnet mirror token. Reports show the real token with real CoinGecko data. Buys run on devnet against a mirror of the token, through the same guard program, with test funds.',
  mainnet: 'Mainnet: view only. You see the report and a live Jupiter quote. Nothing is signed or sent.',
}

/** Says, on every screen that needs it, which world the app is acting in. */
export function GuardUiModeBanner({ switchable = false }: { switchable?: boolean }) {
  const mode = useGuardMode()

  return (
    <View className="gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-900 dark:bg-sky-950">
      {switchable ? (
        <View className="flex-row rounded-xl bg-white p-1 dark:bg-black">
          {MODES.map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: mode === item.mode }}
              className={cn('flex-1 items-center rounded-lg py-2', mode === item.mode && 'bg-sky-600')}
              key={item.mode}
              onPress={() => setGuardMode(item.mode)}
            >
              <Text
                className={cn(
                  'font-semibold',
                  mode === item.mode ? 'text-white' : 'text-neutral-600 dark:text-neutral-300',
                )}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View className="flex-row gap-2">
        <Ionicons color="#0284C7" name={mode === 'judge' ? 'flask' : 'eye'} size={18} style={{ marginTop: 2 }} />
        <Text className="flex-1 text-sm leading-5 text-sky-900 dark:text-sky-100">{EXPLAIN[mode]}</Text>
      </View>
    </View>
  )
}
