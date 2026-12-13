import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { cn } from 'heroui-native/utils'
import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { BackendError } from '@/features/guard/data-access/backend'
import { useGuardMode } from '@/features/guard/data-access/guard-mode'
import { claimFaucet, isReady, useScenarios } from '@/features/guard/data-access/judge'
import { DEFAULT_RULES, type Rules } from '@/features/guard/data-access/rules'
import { saveRules } from '@/features/guard/data-access/save-rules'
import { SendProblem, type SendStage } from '@/features/guard/data-access/send-transaction'
import { useJudgeFunds } from '@/features/guard/data-access/use-judge-funds'
import { useRules } from '@/features/guard/data-access/use-rules'
import { GuardUiFact } from '@/features/guard/ui/guard-ui-fact'
import { GuardUiModeBanner } from '@/features/guard/ui/guard-ui-mode-banner'
import { explorerTxUrl, shortAddress } from '@/features/guard/util/format'
import { optionsFor, RULE_FIELDS, type RuleField, sameRules } from '@/features/guard/util/rule-options'
import { useTheme } from '@/features/shell/data-access/use-theme'

/** Rent of a rules account plus the fee, with room to spare. */
const MIN_LAMPORTS = 3_000_000n

const STAGE_TEXT: Record<SendStage, string> = {
  confirming: 'Waiting for the chain…',
  preparing: 'Preparing…',
  sending: 'Sending to devnet…',
  wallet: 'Approve the change in your wallet…',
}

function problemText(error: unknown): string {
  if (error instanceof SendProblem || error instanceof BackendError) {
    return error.message
  }
  const message = error instanceof Error ? error.message : String(error)
  if (/cancel|declin|reject|denied|not authorized/i.test(message)) {
    return 'The wallet did not sign. Nothing changed.'
  }
  if (/fetch failed|network request failed|unable to resolve host|timed? ?out/i.test(message)) {
    return 'The network could not be reached. Nothing changed. Check the connection and try again.'
  }
  return message || 'Something went wrong. Nothing changed.'
}

/**
 * The user's limits, as they stand in their rules account on-chain, and the form that
 * changes them. Saving is a transaction the wallet signs; nobody else can change them.
 */
export function GuardFeatureRules() {
  const queryClient = useQueryClient()
  const { tintColor } = useTheme()
  const mode = useGuardMode()
  const { client, cluster } = useAppCluster()
  const { account, connect, signTransactions } = useMobileWallet()
  const { account: onChain, isLoading, rules: saved } = useRules()
  const scenarios = useScenarios()
  const registry = isReady(scenarios.data) ? scenarios.data : undefined
  const user = account?.address
  const funds = useJudgeFunds(user, registry)

  // What the user has changed and not saved yet; everything else follows the account.
  const [edits, setEdits] = useState<Partial<Rules>>({})
  const [stage, setStage] = useState<SendStage | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [lastSave, setLastSave] = useState<{ signature: string; created: boolean } | null>(null)
  const [claiming, setClaiming] = useState(false)

  const draft: Rules = { ...saved, ...edits }
  const exists = !!onChain
  const changed = !sameRules(draft, saved)
  // An account made elsewhere may trust another signer or quote token; saving here fixes that.
  const trustMismatch =
    !!onChain && !!registry && (onChain.attestor !== registry.attestor || onChain.quoteMint !== registry.quote.mint)
  const canSave = mode === 'judge' && cluster.id === 'solana:devnet' && !!registry
  const needsFunds = !!funds.data && funds.data.lamports < MIN_LAMPORTS
  const busy = stage !== null

  async function save() {
    if (!user || !registry) {
      return
    }
    setProblem(null)
    setLastSave(null)
    try {
      setStage('preparing')
      const result = await saveRules(
        { exists, registry, rules: draft, user },
        { client, onStage: setStage, signTransactions },
      )
      await queryClient.invalidateQueries({ queryKey: ['rules'] })
      void queryClient.invalidateQueries({ queryKey: ['judge-funds'] })
      setEdits({})
      setLastSave(result)
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setStage(null)
    }
  }

  async function getFunds() {
    if (!user) {
      return
    }
    setClaiming(true)
    setProblem(null)
    try {
      await claimFaucet(user)
      await funds.refetch()
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setClaiming(false)
    }
  }

  return (
    <ScrollView className="flex-1 bg-white dark:bg-black" contentContainerClassName="gap-5 px-4 pb-10 pt-2">
      <Text className="text-base leading-6 text-neutral-600 dark:text-neutral-300">
        These are your limits. They live in your own account on-chain, and the guard program holds every guarded buy and
        exit to them, inside the transaction. Only your wallet can change them.
      </Text>

      <View
        className={cn(
          'flex-row items-center gap-3 rounded-2xl p-4',
          exists ? 'bg-emerald-50 dark:bg-emerald-950' : 'bg-neutral-100 dark:bg-neutral-900',
        )}
      >
        {isLoading ? (
          <ActivityIndicator color={tintColor} />
        ) : (
          <Ionicons
            color={exists ? '#059669' : '#6B7280'}
            name={exists ? 'shield-checkmark' : 'shield-outline'}
            size={24}
          />
        )}
        <Text className="flex-1 text-sm leading-5 text-neutral-800 dark:text-neutral-100">
          {!user
            ? 'No wallet connected. These are the default rules a new account starts with.'
            : isLoading
              ? 'Reading your rules account…'
              : exists
                ? 'Read from your rules account on-chain.'
                : 'You have no rules account yet. These are the defaults; saving creates the account.'}
        </Text>
      </View>

      {RULE_FIELDS.map((field) => (
        <RuleChoice
          disabled={busy}
          field={field}
          key={field.key}
          onChange={(value) => {
            setEdits((current) => ({ ...current, [field.key]: value }))
            setLastSave(null)
          }}
          saved={saved[field.key]}
          value={draft[field.key]}
        />
      ))}

      <Card className="gap-3 p-5">
        <Card.Title className="text-lg font-bold">Always on</Card.Title>
        {[
          'Nobody can create more of the token (no live mint authority)',
          'Nobody can freeze it in your wallet (no live freeze authority)',
          'No Token-2022 extension that can block, tax or take tokens',
          'The CoinGecko snapshot is signed by the key below, for this token, and is under a minute old',
        ].map((line) => (
          <View className="flex-row gap-3" key={line}>
            <Ionicons color="#059669" name="lock-closed" size={16} style={{ marginTop: 2 }} />
            <Text className="flex-1 text-sm leading-5 text-neutral-800 dark:text-neutral-100">{line}</Text>
          </View>
        ))}
      </Card>

      <Card className="gap-3 p-5">
        <Card.Title className="text-lg font-bold">Who your rules trust</Card.Title>
        <GuardUiFact
          label="CoinGecko snapshots signed by"
          value={shortAddress(onChain?.attestor ?? registry?.attestor ?? '', 6) || '–'}
        />
        <GuardUiFact
          label="Paid with"
          value={
            registry && (!onChain || onChain.quoteMint === registry.quote.mint)
              ? `${registry.quote.symbol} (${registry.quote.name})`
              : shortAddress(onChain?.quoteMint ?? '', 6) || '–'
          }
        />
        <Text className="text-xs leading-4 text-neutral-500 dark:text-neutral-400">
          The signer is Guarded&apos;s open-source attestor. It can only pass on what CoinGecko reports: the mint,
          freeze, extension, liquidity and price checks never depend on it.
        </Text>
        {trustMismatch ? (
          <Text className="text-sm leading-5 text-amber-700 dark:text-amber-300">
            Your account trusts a different signer or quote token than judge mode uses, so guarded buys here would be
            refused. Saving sets both to judge mode&apos;s.
          </Text>
        ) : null}
      </Card>

      <View className="gap-3">
        {lastSave ? (
          <View className="gap-2 rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950">
            <View className="flex-row items-center gap-2">
              <Ionicons color="#059669" name="checkmark-circle" size={20} />
              <Text className="flex-1 text-base font-semibold text-emerald-900 dark:text-emerald-100">
                {lastSave.created ? 'Your rules account was created on-chain' : 'Your rules were updated on-chain'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="link"
              hitSlop={8}
              onPress={() => void Linking.openURL(explorerTxUrl(lastSave.signature))}
            >
              <Text className="text-sm text-emerald-800 underline dark:text-emerald-200">
                {`See transaction ${shortAddress(lastSave.signature, 8)} on Solana Explorer`}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {problem ? (
          <Text accessibilityLiveRegion="polite" className="text-sm leading-5 text-red-600 dark:text-red-400">
            {problem}
          </Text>
        ) : null}

        {busy ? (
          <View className="flex-row items-center gap-3 rounded-xl bg-sky-50 p-4 dark:bg-sky-950">
            <ActivityIndicator color={tintColor} />
            <Text accessibilityLiveRegion="polite" className="flex-1 text-base text-sky-900 dark:text-sky-100">
              {STAGE_TEXT[stage]}
            </Text>
          </View>
        ) : !canSave ? (
          <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
            {mode !== 'judge'
              ? 'Mainnet mode is view-only: rules are saved on devnet, in judge mode.'
              : cluster.id !== 'solana:devnet'
                ? 'Judge mode runs on devnet. Choose Devnet in Settings.'
                : 'The backend has not answered yet, so the rules cannot be saved right now.'}
          </Text>
        ) : !user ? (
          <Button onPress={() => void connect().catch((error: unknown) => setProblem(problemText(error)))} size="lg">
            Connect wallet
          </Button>
        ) : needsFunds ? (
          <>
            <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
              Saving is a transaction, and this wallet has no devnet SOL for it.
            </Text>
            <Button isDisabled={claiming} onPress={() => void getFunds()} size="lg">
              {claiming ? 'Sending test funds…' : 'Get test funds'}
            </Button>
          </>
        ) : (
          <>
            <Button
              isDisabled={isLoading || (exists && !changed && !trustMismatch)}
              onPress={() => void save()}
              size="lg"
            >
              {exists ? (changed || trustMismatch ? 'Save on-chain' : 'Saved on-chain') : 'Create my rules on-chain'}
            </Button>
            {changed ? (
              <View className="flex-row gap-3">
                <Button className="flex-1" onPress={() => setEdits({})} variant="outline">
                  Undo changes
                </Button>
                {sameRules(draft, DEFAULT_RULES) ? null : (
                  <Button className="flex-1" onPress={() => setEdits({ ...DEFAULT_RULES })} variant="outline">
                    Use the defaults
                  </Button>
                )}
              </View>
            ) : sameRules(draft, DEFAULT_RULES) ? null : (
              <Button onPress={() => setEdits({ ...DEFAULT_RULES })} variant="outline">
                Use the defaults
              </Button>
            )}
          </>
        )}
      </View>

      <GuardUiModeBanner />
    </ScrollView>
  )
}

function RuleChoice({
  disabled,
  field,
  onChange,
  saved,
  value,
}: {
  disabled: boolean
  field: RuleField
  onChange: (value: number) => void
  saved: number
  value: number
}) {
  return (
    <Card className="gap-3 p-5">
      <View className="gap-1">
        <View className="flex-row items-center justify-between gap-3">
          <Card.Title className="flex-1 text-lg font-bold">{field.title}</Card.Title>
          {value !== saved ? (
            <Text className="text-xs font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">
              Not saved
            </Text>
          ) : null}
        </View>
        <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">{field.help}</Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {optionsFor(field, saved).map((option) => (
          <Pressable
            accessibilityLabel={`${field.title} ${field.label(option)}`}
            accessibilityRole="button"
            accessibilityState={{ selected: option === value }}
            className={cn(
              'rounded-xl border px-4 py-2.5',
              option === value
                ? 'border-sky-600 bg-sky-600'
                : 'border-neutral-300 bg-white dark:border-neutral-700 dark:bg-black',
            )}
            disabled={disabled}
            key={option}
            onPress={() => onChange(option)}
          >
            <Text
              className={cn(
                'text-base font-semibold',
                option === value ? 'text-white' : 'text-neutral-800 dark:text-neutral-100',
              )}
            >
              {field.label(option)}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text className="text-xs text-neutral-500 dark:text-neutral-400">{field.source}</Text>
    </Card>
  )
}
