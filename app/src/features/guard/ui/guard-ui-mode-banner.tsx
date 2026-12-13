import Ionicons from '@expo/vector-icons/Ionicons'
import { cn } from 'heroui-native/utils'
import { Pressable, View } from 'react-native'

import { type GuardMode, setGuardMode, useGuardMode } from '@/features/guard/data-access/guard-mode'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'

const MODES: { label: string; mode: GuardMode }[] = [
  { label: 'Judge mode', mode: 'judge' },
  { label: 'Mainnet', mode: 'mainnet' },
]

const EXPLAIN: Record<GuardMode, string> = {
  judge:
    'Judge mode: devnet mirror token. Reports show the real token with real CoinGecko data. Buys run on devnet against a mirror of the token, through the same guard program, with test funds.',
  mainnet: 'Mainnet: view only. You see the report and a live Jupiter quote. Nothing is signed or sent.',
}

/** Says, on every screen that needs it, which world the app is acting in. A quiet note, never a call to action. */
export function GuardUiModeBanner({ switchable = false }: { switchable?: boolean }) {
  const mode = useGuardMode()

  return (
    <View className="gap-3 border-t border-border pt-4">
      {switchable ? (
        <View className="flex-row rounded-lg bg-surface p-1">
          {MODES.map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: mode === item.mode }}
              className={cn(
                'min-h-10 flex-1 items-center justify-center rounded-md',
                mode === item.mode && 'bg-accent',
              )}
              key={item.mode}
              onPress={() => setGuardMode(item.mode)}
            >
              <ShellUiText
                // The selected side is bone, so its text is ink.
                className={cn('font-ui-medium', mode === item.mode && 'text-accent-foreground')}
                tone={mode === item.mode ? 'foreground' : 'muted'}
                variant="small"
              >
                {item.label}
              </ShellUiText>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View className="flex-row gap-2.5">
        <Ionicons
          color={palette.faint}
          name={mode === 'judge' ? 'flask-outline' : 'eye-outline'}
          size={16}
          style={{ marginTop: 2 }}
        />
        <ShellUiText className="flex-1" variant="small">
          {EXPLAIN[mode]}
        </ShellUiText>
      </View>
    </View>
  )
}
