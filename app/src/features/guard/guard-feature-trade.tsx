import Ionicons from '@expo/vector-icons/Ionicons'
import { address } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import { useToast } from 'heroui-native/toast'
import { useMemo, useState } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { BackendError } from '@/features/guard/data-access/backend'
import { useGuardMode } from '@/features/guard/data-access/guard-mode'
import { askForNotifications } from '@/features/guard/data-access/notify'
import { claimFaucet, fetchQuote, isReady, type Side, useScenarios } from '@/features/guard/data-access/judge'
import { prepareTrade, sendTrade, TradeProblem, type TradeStage } from '@/features/guard/data-access/trade'
import { recordOutcome } from '@/features/guard/data-access/trade-history'
import { useJudgeFunds } from '@/features/guard/data-access/use-judge-funds'
import { useReport } from '@/features/guard/data-access/use-report'
import { useRules } from '@/features/guard/data-access/use-rules'
import { GuardUiAttribution } from '@/features/guard/ui/guard-ui-attribution'
import { GuardUiFact } from '@/features/guard/ui/guard-ui-fact'
import { GuardUiModeBanner } from '@/features/guard/ui/guard-ui-mode-banner'
import { GuardUiTokenAvatar } from '@/features/guard/ui/guard-ui-token-avatar'
import { evaluateRules } from '@/features/guard/util/evaluate-rules'
import { formatPercent, formatSmall, formatUnits, shortAddress } from '@/features/guard/util/format'
import { findTokenAccount } from '@/features/guard/util/guard-instructions'
import { priceGapFromPrices } from '@/features/guard/util/price-gap'
import { resultHref } from '@/features/guard/util/routes'
import { ShellUiButton } from '@/features/shell/ui/shell-ui-button'
import { ShellUiChoice } from '@/features/shell/ui/shell-ui-choice'
import { ShellUiNote } from '@/features/shell/ui/shell-ui-note'
import { ShellUiProgress } from '@/features/shell/ui/shell-ui-progress'
import { ShellUiSection } from '@/features/shell/ui/shell-ui-section'
import { ShellUiText } from '@/features/shell/ui/shell-ui-text'
import { palette } from '@/features/shell/util/palette'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'
import { formatError } from '@/features/wallet/util/format-error'

const SPEND_CHOICES = ['0.05', '0.1', '0.5']
const MIN_FEE_LAMPORTS = 2_000_000n

const STAGE_TEXT: Record<TradeStage, string> = {
  confirming: 'Waiting for the chain to decide…',
  preparing: 'Getting a fresh CoinGecko snapshot and quote…',
  sending: 'Sending to devnet…',
  wallet: 'Approve the transaction in your wallet…',
}

function toUnits(amount: string, decimals: number): bigint {
  const [whole, fraction = ''] = amount.split('.')
  return BigInt(whole + fraction.padEnd(decimals, '0').slice(0, decimals))
}

function problemText(error: unknown): string {
  if (error instanceof TradeProblem || error instanceof BackendError) {
    return error.message
  }
  const message = formatError(error)
  if (/cancel|declin|reject|denied|not authorized/i.test(message)) {
    return 'The wallet did not sign. Nothing was sent.'
  }
  if (/fetch failed|network request failed|unable to resolve host|timed? ?out/i.test(message)) {
    return 'The network could not be reached. Nothing was sent. Check the connection and try again.'
  }
  return message || 'Something went wrong. Nothing was sent.'
}

/**
 * A guarded buy (or a guarded exit) in judge mode: the amount, the price check against
 * CoinGecko before anything is signed, then one transaction signed in the wallet.
 */
export function GuardFeatureTrade({ mint, side }: { mint: string; side: Side }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const mode = useGuardMode()
  const { client, cluster } = useAppCluster()
  const { account, connect, signTransactions } = useMobileWallet()
  const report = useReport(mint)
  const scenarios = useScenarios()
  const { rules, source: rulesSource } = useRules()

  const registry = isReady(scenarios.data) ? scenarios.data : undefined
  const scenario = registry?.scenarios.find((item) => item.realMint === mint)
  const user = account?.address
  const seeker = useSeeker()
  const funds = useJudgeFunds(user, registry)

  const [spend, setSpend] = useState('0.1')
  const [stage, setStage] = useState<TradeStage | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [freshGap, setFreshGap] = useState<number | null>(null)
  const [claiming, setClaiming] = useState(false)

  // A guarded exit sells everything the wallet holds of the token.
  const held = useQuery({
    enabled: side === 'sell' && !!user && !!scenario,
    queryFn: async () => {
      const account_ = await findTokenAccount(
        user!,
        address(scenario!.mirrorMint),
        address(scenario!.mirrorTokenProgram),
      )
      const balance = await client.rpc
        .getTokenAccountBalance(account_, { commitment: 'confirmed' })
        .send()
        .catch(() => null)
      return BigInt(balance?.value.amount ?? '0')
    },
    queryKey: ['held', cluster.url, user, scenario?.mirrorMint],
  })

  const quoteDecimals = registry?.quote.decimals ?? 9
  const amountIn = side === 'buy' ? toUnits(spend, quoteDecimals) : (held.data ?? 0n)
  const quote = useQuery({
    enabled: !!scenario && amountIn > 0n,
    queryFn: () => fetchQuote({ amount: amountIn, scenario: scenario!.id, side }),
    queryKey: ['quote', scenario?.id, side, amountIn.toString()],
    refetchInterval: 15_000,
  })

  const facts = report.data?.facts
  const evaluation = useMemo(() => (facts ? evaluateRules(facts, rules) : null), [facts, rules])
  const reference = facts?.priceSol ?? null
  const previewGap = quote.data && reference ? priceGapFromPrices(quote.data.priceSol, reference) : null
  const worse =
    !!quote.data && !!reference && (side === 'buy' ? quote.data.priceSol > reference : quote.data.priceSol < reference)
  const gapLimit = side === 'buy' ? rules.maxPriceGapPct : rules.maxExitSlippagePct
  const gap = freshGap ?? previewGap
  // A buy is held to the limit in both directions; an exit only when it pays less.
  const gapTooWide = gap !== null && gap > gapLimit && (side === 'buy' || worse)
  const failedRules = side === 'buy' && evaluation ? evaluation.rules.filter((rule) => rule.status === 'fail') : []
  const willReject = gapTooWide || failedRules.length > 0

  if (!report.data || scenarios.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-background p-5">
        <ActivityIndicator color={palette.foreground} />
      </View>
    )
  }
  if (mode !== 'judge' || !registry || !scenario || cluster.id !== 'solana:devnet') {
    return (
      <View className="flex-1 justify-center gap-4 bg-background p-5">
        <ShellUiText variant="verdict">Nothing to sign here</ShellUiText>
        <ShellUiText tone="muted">
          {mode !== 'judge'
            ? 'Mainnet mode is view-only: it shows the report and a live quote, and never asks for a signature.'
            : cluster.id !== 'solana:devnet'
              ? 'Judge mode runs on devnet. Choose Devnet in Settings.'
              : 'This token has no devnet mirror. Pick one of the four prepared tokens on the first screen.'}
        </ShellUiText>
        <ShellUiButton label="Back" onPress={() => router.back()} />
      </View>
    )
  }

  const token = report.data
  const quoteSymbol = registry.quote.symbol
  const needsFunds =
    !!funds.data &&
    (funds.data.lamports < MIN_FEE_LAMPORTS ||
      (side === 'buy' && (funds.data.quoteUnits === null || funds.data.quoteUnits < amountIn)))
  const busy = stage !== null
  const nothingToSell = side === 'sell' && held.data !== undefined && held.data === 0n

  async function getFunds() {
    if (!user) {
      return
    }
    setClaiming(true)
    setProblem(null)
    try {
      const claim = await claimFaucet(user)
      toast.show({
        label: claim.sol
          ? `Test funds arrived: ${claim.sol} SOL and ${claim.quote} ${claim.quoteSymbol}`
          : `Test funds arrived: ${claim.quote} ${claim.quoteSymbol}`,
        variant: 'success',
      })
      await funds.refetch()
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setClaiming(false)
    }
  }

  async function trade() {
    if (!user || !registry || !scenario) {
      return
    }
    setProblem(null)
    try {
      setStage('preparing')
      const prepared = await prepareTrade({ amountIn, client, defaultRules: rules, registry, scenario, side, user })
      // The price moved past the limit since the screen was drawn: say so before the wallet opens.
      const limit = side === 'buy' ? prepared.limits.maxPriceGapPct : prepared.limits.maxExitSlippagePct
      if (prepared.gapPct > limit && !gapTooWide) {
        setFreshGap(prepared.gapPct)
        return
      }
      const outcome = await sendTrade(prepared, { client, onStage: setStage, signTransactions })
      recordOutcome(outcome)
      if (outcome.status === 'passed' && side === 'buy') {
        // The token is now watched for a rug: an alarm needs the notification permission.
        void askForNotifications()
      }
      // A refusal or a completed trade is felt on the result screen, as its seal lands.
      if (outcome.status === 'failed') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined)
      }
      void queryClient.invalidateQueries({ queryKey: ['judge-funds'] })
      void queryClient.invalidateQueries({ queryKey: ['rules'] })
      void queryClient.invalidateQueries({ queryKey: ['held'] })
      router.replace(resultHref(outcome.signature))
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setStage(null)
    }
  }

  const steps = [
    'Verify the signed CoinGecko snapshot',
    side === 'buy' ? 'guard_begin: check your rules on-chain' : 'exit_begin: record your balances',
    'Swap on the devnet demo pool',
    side === 'buy' ? 'guard_end: check the price you actually got' : 'exit_end: check the price you actually got',
  ]

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-6 px-5 pb-10 pt-3">
      <View className="flex-row items-center gap-3">
        <GuardUiTokenAvatar imageUrl={token.imageUrl} size={44} symbol={token.symbol} />
        <View className="flex-1">
          <ShellUiText numberOfLines={1} variant="title">
            {side === 'buy' ? `Buy ${scenario.symbol}` : `Sell ${scenario.symbol}`}
          </ShellUiText>
          <ShellUiText numberOfLines={1} variant="small">
            {`Devnet mirror of ${token.name ?? scenario.symbol} · ${shortAddress(scenario.mirrorMint)}`}
          </ShellUiText>
        </View>
      </View>

      <View className="gap-5">
        <View className="gap-3">
          <ShellUiText variant="label">{side === 'buy' ? 'You pay' : 'You sell'}</ShellUiText>
          {side === 'buy' ? (
            <View className="flex-row gap-2">
              {SPEND_CHOICES.map((choice) => (
                <ShellUiChoice
                  accessibilityLabel={`Pay ${choice} ${quoteSymbol}`}
                  disabled={busy}
                  grow
                  key={choice}
                  label={`${choice} ${quoteSymbol}`}
                  onPress={() => {
                    setSpend(choice)
                    setFreshGap(null)
                  }}
                  selected={spend === choice}
                />
              ))}
            </View>
          ) : (
            <ShellUiText selectable variant="figure">
              {held.data === undefined ? '…' : `${formatUnits(held.data, scenario.decimals)} ${scenario.symbol}`}
            </ShellUiText>
          )}
        </View>
        <View className="gap-1.5">
          <ShellUiText variant="label">You get about</ShellUiText>
          <ShellUiText selectable variant="figure">
            {quote.data
              ? side === 'buy'
                ? `${formatUnits(quote.data.outAmount, scenario.decimals)} ${scenario.symbol}`
                : `${formatUnits(quote.data.outAmount, quoteDecimals)} ${quoteSymbol}`
              : quote.isError
                ? 'No quote'
                : '…'}
          </ShellUiText>
          {quote.data ? (
            <ShellUiText variant="small">
              {quote.data.source === 'jupiter'
                ? `Jupiter's live quote for the real token${quote.data.route.length ? ` (${quote.data.route.join(', ')})` : ''}.`
                : "CoinGecko's pool price for the real token (Jupiter gave no quote)."}
              {quote.data.skewBps
                ? ` This demo pool fills ${quote.data.skewBps / 100}% worse than that, on purpose.`
                : ''}
            </ShellUiText>
          ) : null}
        </View>
      </View>

      <ShellUiSection label="Price check">
        <GuardUiFact label="CoinGecko's price" value={reference ? `${formatSmall(reference)} SOL` : '–'} />
        <GuardUiFact label="This quote" value={quote.data ? `${formatSmall(quote.data.priceSol)} SOL` : '–'} />
        <GuardUiFact
          label="Gap"
          tone={gap === null ? undefined : gapTooWide ? 'danger' : 'success'}
          value={gap === null ? '–' : `${formatPercent(gap, gap < 10 ? 2 : 1)} · your limit ${formatPercent(gapLimit)}`}
        />
        {gap !== null ? (
          <ShellUiNote icon={gapTooWide ? 'warning-outline' : undefined} tone={gapTooWide ? 'danger' : 'success'}>
            {gapTooWide
              ? side === 'buy'
                ? `You would pay ${formatPercent(gap)} ${worse ? 'more' : 'less'} than CoinGecko's price. That is past your limit: the guard program will undo this buy on-chain.`
                : `You would get ${formatPercent(gap)} less than CoinGecko's price. That is past your limit: the guard program will undo this sale on-chain.`
              : 'Within your limit. The guard program measures the real figure again after the swap.'}
          </ShellUiNote>
        ) : null}
        <GuardUiAttribution />
      </ShellUiSection>

      {failedRules.length ? (
        <ShellUiSection>
          <ShellUiNote
            icon="lock-closed-outline"
            title={`Your rules say no: ${failedRules.map((rule) => rule.title.toLowerCase()).join(', ')}`}
            tone="danger"
          >
            You can still send it. The guard program will refuse it on-chain and undo the whole transaction; nothing but
            the network fee leaves your wallet.
          </ShellUiNote>
        </ShellUiSection>
      ) : null}

      <ShellUiSection label="What you sign">
        <ShellUiText variant="small">One transaction. If any step fails, all of it is undone.</ShellUiText>
        <View className="gap-2.5 py-1">
          {steps.map((step, index) => (
            <View className="flex-row gap-3" key={step}>
              <ShellUiText tone="faint" variant="data">
                {index + 1}
              </ShellUiText>
              <ShellUiText className="flex-1" tone="foreground" variant="small">
                {step}
              </ShellUiText>
            </View>
          ))}
        </View>
        <ShellUiText tone="faint" variant="small">
          {rulesSource === 'on-chain'
            ? 'Held to the rules in your rules account.'
            : 'You have no rules account yet: this transaction also creates it, with the default rules.'}
        </ShellUiText>
      </ShellUiSection>

      <ShellUiSection>
        {user ? (
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1 gap-0.5">
              <ShellUiText className="font-ui-medium" selectable>
                {seeker.domain ? `${seeker.domain} · ${shortAddress(user)}` : `Wallet ${shortAddress(user)}`}
              </ShellUiText>
              <ShellUiText tone="muted" variant="data">
                {funds.data
                  ? `${formatUnits(funds.data.lamports, 9)} devnet SOL · ${formatUnits(funds.data.quoteUnits ?? 0n, quoteDecimals)} ${quoteSymbol}`
                  : 'Reading balances…'}
              </ShellUiText>
            </View>
            {needsFunds ? null : <Ionicons color={palette.success} name="checkmark" size={18} />}
          </View>
        ) : null}

        {problem ? (
          <ShellUiText accessibilityLiveRegion="polite" selectable tone="danger" variant="small">
            {problem}
          </ShellUiText>
        ) : null}

        {busy ? (
          <ShellUiProgress text={STAGE_TEXT[stage]} />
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
              {`This wallet needs test funds: devnet SOL for the fee and ${quoteSymbol}, a stand-in for SOL with no value.`}
            </ShellUiText>
            <ShellUiButton
              disabled={claiming}
              label={claiming ? 'Sending test funds…' : 'Get test funds'}
              onPress={() => void getFunds()}
              variant="primary"
            />
          </>
        ) : nothingToSell ? (
          <ShellUiText tone="muted">{`This wallet holds no ${scenario.symbol}.`}</ShellUiText>
        ) : (
          // Only a trade the rules allow is the screen's main action. One they refuse is offered, not urged.
          <ShellUiButton
            disabled={!quote.data || amountIn === 0n}
            icon={willReject ? 'arrow-forward-outline' : 'shield-checkmark-outline'}
            label={
              willReject
                ? 'Send it anyway: let the chain decide'
                : side === 'buy'
                  ? 'Sign guarded buy'
                  : 'Sign guarded exit'
            }
            onPress={() => void trade()}
            variant={willReject ? 'secondary' : 'primary'}
          />
        )}
      </ShellUiSection>

      <GuardUiModeBanner />
    </ScrollView>
  )
}
