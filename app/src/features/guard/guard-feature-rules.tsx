import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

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
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiChoice } from '@/features/shell/ui/shell-ui-choice'
import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'
import { ShellUiProgress } from '@/features/shell/ui/shell-ui-progress'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'
import { formatError } from '@/features/wallet/util/format-error'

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
  const message = formatError(error)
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
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-6 px-5 pb-10 pt-3">
      <View className="gap-4">
        <ShellUiText tone="muted">
          These are your limits. They live in your own account on-chain, and the guard program holds every guarded buy
          and exit to them, inside the transaction. Only your wallet can change them.
        </ShellUiText>
        <ShellUiNote
          icon={exists ? 'shield-checkmark-outline' : 'shield-outline'}
          tone={exists && !isLoading ? 'success' : 'faint'}
        >
          {!user
            ? 'No wallet connected. These are the default rules a new account starts with.'
            : isLoading
              ? 'Reading your rules account…'
              : exists
                ? 'Read from your rules account on-chain.'
                : 'You have no rules account yet. These are the defaults; saving creates the account.'}
        </ShellUiNote>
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

      <ShellUiSection label="Always on">
        {[
          'Nobody can create more of the token (no live mint authority)',
          'Nobody can freeze it in your wallet (no live freeze authority)',
          'No Token-2022 extension that can block, tax or take tokens',
          'The CoinGecko snapshot is signed by the key below, for this token, and is under a minute old',
        ].map((line) => (
          <View className="flex-row gap-3" key={line}>
            <Ionicons color={palette.muted} name="lock-closed-outline" size={16} style={{ marginTop: 2 }} />
            <ShellUiText className="flex-1" tone="foreground" variant="small">
              {line}
            </ShellUiText>
          </View>
        ))}
      </ShellUiSection>

      <ShellUiSection label="Who your rules trust">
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
        <ShellUiText tone="faint" variant="small">
          The signer is Guarded&apos;s open-source attestor. It can only pass on what CoinGecko reports: the mint,
          freeze, extension, liquidity and price checks never depend on it.
        </ShellUiText>
        {trustMismatch ? (
          <ShellUiNote tone="warning">
            Your account trusts a different signer or quote token than judge mode uses, so guarded buys here would be
            refused. Saving sets both to judge mode&apos;s.
          </ShellUiNote>
        ) : null}
      </ShellUiSection>

      <ShellUiSection>
        {lastSave ? (
          <View className="gap-2">
            <ShellUiNote
              title={lastSave.created ? 'Your rules account was created on-chain' : 'Your rules were updated on-chain'}
              tone="success"
            />
            <Pressable
              accessibilityRole="link"
              className="pl-[30px] active:opacity-60"
              hitSlop={8}
              onPress={() => void Linking.openURL(explorerTxUrl(lastSave.signature))}
            >
              <ShellUiText className="underline" tone="muted" variant="small">
                {`See transaction ${shortAddress(lastSave.signature, 8)} on Solana Explorer`}
              </ShellUiText>
            </Pressable>
          </View>
        ) : null}

        {problem ? (
          <ShellUiText accessibilityLiveRegion="polite" selectable tone="danger" variant="small">
            {problem}
          </ShellUiText>
        ) : null}

        {busy ? (
          <ShellUiProgress text={STAGE_TEXT[stage]} />
        ) : !canSave ? (
          <ShellUiText variant="small">
            {mode !== 'judge'
              ? 'Mainnet mode is view-only: rules are saved on devnet, in judge mode.'
              : cluster.id !== 'solana:devnet'
                ? 'Judge mode runs on devnet. Choose Devnet in Settings.'
                : 'The backend has not answered yet, so the rules cannot be saved right now.'}
          </ShellUiText>
        ) : !user ? (
          <ShellUiButton
            icon="wallet-outline"
            label="Connect wallet"
            onPress={() => void connect().catch((error: unknown) => setProblem(problemText(error)))}
            variant="primary"
          />
        ) : needsFunds ? (
          <>
            <ShellUiText variant="small">
              Saving is a transaction, and this wallet has no devnet SOL for it.
            </ShellUiText>
            <ShellUiButton
              disabled={claiming}
              label={claiming ? 'Sending test funds…' : 'Get test funds'}
              onPress={() => void getFunds()}
              variant="primary"
            />
          </>
        ) : (
          <>
            <ShellUiButton
              disabled={isLoading || (exists && !changed && !trustMismatch)}
              label={
                exists ? (changed || trustMismatch ? 'Save on-chain' : 'Saved on-chain') : 'Create my rules on-chain'
              }
              onPress={() => void save()}
              variant="primary"
            />
            {changed ? (
              <View className="flex-row gap-3">
                <ShellUiButton grow label="Undo changes" onPress={() => setEdits({})} />
                {sameRules(draft, DEFAULT_RULES) ? null : (
                  <ShellUiButton grow label="Use the defaults" onPress={() => setEdits({ ...DEFAULT_RULES })} />
                )}
              </View>
            ) : sameRules(draft, DEFAULT_RULES) ? null : (
              <ShellUiButton label="Use the defaults" onPress={() => setEdits({ ...DEFAULT_RULES })} />
            )}
          </>
        )}
      </ShellUiSection>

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
    <ShellUiSection>
      <View className="gap-1">
        <View className="flex-row items-baseline justify-between gap-3">
          <ShellUiText className="flex-1" variant="title">
            {field.title}
          </ShellUiText>
          {value !== saved ? (
            <ShellUiText tone="warning" variant="label">
              Not saved
            </ShellUiText>
          ) : null}
        </View>
        <ShellUiText variant="small">{field.help}</ShellUiText>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {optionsFor(field, saved).map((option) => (
          <ShellUiChoice
            accessibilityLabel={`${field.title} ${field.label(option)}`}
            disabled={disabled}
            key={option}
            label={field.label(option)}
            onPress={() => onChange(option)}
            selected={option === value}
          />
        ))}
      </View>
      <ShellUiText tone="faint" variant="small">
        {field.source}
      </ShellUiText>
    </ShellUiSection>
  )
}
