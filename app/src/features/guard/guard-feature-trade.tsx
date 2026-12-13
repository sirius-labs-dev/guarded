import Ionicons from '@expo/vector-icons/Ionicons'
import { address } from '@solana/kit'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Haptics from 'expo-haptics'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useToast } from 'heroui-native/toast'
import { cn } from 'heroui-native/utils'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'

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
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useSeeker } from '@/features/wallet/data-access/use-seeker'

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
  const message = error instanceof Error ? error.message : String(error)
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
  const { tintColor } = useTheme()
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
      <View className="flex-1 items-center justify-center gap-4 bg-white p-6 dark:bg-black">
        <ActivityIndicator color={tintColor} size="large" />
      </View>
    )
  }
  if (mode !== 'judge' || !registry || !scenario || cluster.id !== 'solana:devnet') {
    return (
      <View className="flex-1 justify-center gap-4 bg-white p-6 dark:bg-black">
        <Text className="text-2xl font-bold text-neutral-900 dark:text-white">Nothing to sign here</Text>
        <Text className="text-base leading-6 text-neutral-600 dark:text-neutral-300">
          {mode !== 'judge'
            ? 'Mainnet mode is view-only: it shows the report and a live quote, and never asks for a signature.'
            : cluster.id !== 'solana:devnet'
              ? 'Judge mode runs on devnet. Choose Devnet in Settings.'
              : 'This token has no devnet mirror. Pick one of the four prepared tokens on the first screen.'}
        </Text>
        <Button onPress={() => router.back()} variant="outline">
          Back
        </Button>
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
      // A refusal is felt on the result screen, as its seal lands.
      if (outcome.status !== 'rejected') {
        void Haptics.notificationAsync(
          outcome.status === 'passed'
            ? Haptics.NotificationFeedbackType.Success
            : Haptics.NotificationFeedbackType.Warning,
        ).catch(() => undefined)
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

  return (
    <ScrollView className="flex-1 bg-white dark:bg-black" contentContainerClassName="gap-5 px-4 pb-10 pt-2">
      <View className="flex-row items-center gap-3">
        <GuardUiTokenAvatar imageUrl={token.imageUrl} size={52} symbol={token.symbol} />
        <View className="flex-1">
          <Text className="text-2xl font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
            {side === 'buy' ? `Buy ${scenario.symbol}` : `Sell ${scenario.symbol}`}
          </Text>
          <Text className="text-sm text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
            {`Devnet mirror of ${token.name ?? scenario.symbol} · ${shortAddress(scenario.mirrorMint)}`}
          </Text>
        </View>
      </View>

      <Card className="gap-4 p-5">
        <Card.Title className="text-lg font-bold">{side === 'buy' ? 'You pay' : 'You sell'}</Card.Title>
        {side === 'buy' ? (
          <View className="flex-row gap-2">
            {SPEND_CHOICES.map((choice) => (
              <Pressable
                accessibilityLabel={`Pay ${choice} ${quoteSymbol}`}
                accessibilityRole="button"
                accessibilityState={{ selected: spend === choice }}
                className={cn(
                  'flex-1 items-center rounded-xl border py-3',
                  spend === choice
                    ? 'border-sky-600 bg-sky-600'
                    : 'border-neutral-300 bg-white dark:border-neutral-700 dark:bg-black',
                )}
                disabled={busy}
                key={choice}
                onPress={() => {
                  setSpend(choice)
                  setFreshGap(null)
                }}
              >
                <Text
                  className={cn(
                    'text-base font-semibold',
                    spend === choice ? 'text-white' : 'text-neutral-800 dark:text-neutral-100',
                  )}
                >
                  {`${choice} ${quoteSymbol}`}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text className="text-2xl font-bold text-neutral-900 dark:text-white">
            {held.data === undefined ? '…' : `${formatUnits(held.data, scenario.decimals)} ${scenario.symbol}`}
          </Text>
        )}
        <View className="gap-1">
          <Text className="text-sm text-neutral-500 dark:text-neutral-400">You get about</Text>
          <Text className="text-3xl font-bold text-neutral-900 dark:text-white">
            {quote.data
              ? side === 'buy'
                ? `${formatUnits(quote.data.outAmount, scenario.decimals)} ${scenario.symbol}`
                : `${formatUnits(quote.data.outAmount, quoteDecimals)} ${quoteSymbol}`
              : quote.isError
                ? 'No quote'
                : '…'}
          </Text>
          {quote.data ? (
            <Text className="text-sm leading-5 text-neutral-500 dark:text-neutral-400">
              {quote.data.source === 'jupiter'
                ? `Jupiter's live quote for the real token${quote.data.route.length ? ` (${quote.data.route.join(', ')})` : ''}.`
                : "CoinGecko's pool price for the real token (Jupiter gave no quote)."}
              {quote.data.skewBps
                ? ` This demo pool fills ${quote.data.skewBps / 100}% worse than that, on purpose.`
                : ''}
            </Text>
          ) : null}
        </View>
      </Card>

      <Card className="gap-3 p-5">
        <Card.Title className="text-lg font-bold">Price check</Card.Title>
        <GuardUiFact label="CoinGecko's price" value={reference ? `${formatSmall(reference)} SOL` : '–'} />
        <GuardUiFact label="This quote" value={quote.data ? `${formatSmall(quote.data.priceSol)} SOL` : '–'} />
        <GuardUiFact
          label="Gap"
          value={gap === null ? '–' : `${formatPercent(gap, gap < 10 ? 2 : 1)} · your limit ${formatPercent(gapLimit)}`}
        />
        {gap !== null ? (
          <View
            className={cn(
              'flex-row gap-2 rounded-xl p-3',
              gapTooWide ? 'bg-red-50 dark:bg-red-950' : 'bg-emerald-50 dark:bg-emerald-950',
            )}
          >
            <Ionicons
              color={gapTooWide ? '#DC2626' : '#059669'}
              name={gapTooWide ? 'warning' : 'checkmark-circle'}
              size={18}
              style={{ marginTop: 1 }}
            />
            <Text
              className={cn(
                'flex-1 text-sm leading-5',
                gapTooWide ? 'text-red-800 dark:text-red-200' : 'text-emerald-800 dark:text-emerald-200',
              )}
            >
              {gapTooWide
                ? side === 'buy'
                  ? `You would pay ${formatPercent(gap)} ${worse ? 'more' : 'less'} than CoinGecko's price. That is past your limit: the guard program will undo this buy on-chain.`
                  : `You would get ${formatPercent(gap)} less than CoinGecko's price. That is past your limit: the guard program will undo this sale on-chain.`
                : 'Within your limit. The guard program measures the real figure again after the swap.'}
            </Text>
          </View>
        ) : null}
        <GuardUiAttribution />
      </Card>

      {failedRules.length ? (
        <View className="gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#DC2626" name="hand-left" size={18} />
            <Text className="flex-1 text-base font-semibold text-red-900 dark:text-red-100">
              {`Your rules say no: ${failedRules.map((rule) => rule.title.toLowerCase()).join(', ')}`}
            </Text>
          </View>
          <Text className="text-sm leading-5 text-red-800 dark:text-red-200">
            You can still send it. The guard program will refuse it on-chain and undo the whole transaction; nothing but
            the network fee leaves your wallet.
          </Text>
        </View>
      ) : null}

      <Card className="gap-3 p-5">
        <Card.Title className="text-lg font-bold">What you sign</Card.Title>
        <Card.Description className="leading-5">
          One transaction. If any step fails, all of it is undone.
        </Card.Description>
        {[
          'Verify the signed CoinGecko snapshot',
          side === 'buy' ? 'guard_begin: check your rules on-chain' : 'exit_begin: record your balances',
          'Swap on the devnet demo pool',
          side === 'buy' ? 'guard_end: check the price you actually got' : 'exit_end: check the price you actually got',
        ].map((step, index) => (
          <View className="flex-row items-center gap-3" key={step}>
            <View className="h-6 w-6 items-center justify-center rounded-full bg-neutral-200 dark:bg-neutral-800">
              <Text className="text-xs font-bold text-neutral-700 dark:text-neutral-200">{index + 1}</Text>
            </View>
            <Text className="flex-1 text-sm text-neutral-800 dark:text-neutral-100">{step}</Text>
          </View>
        ))}
        <Text className="text-xs leading-4 text-neutral-500 dark:text-neutral-400">
          {rulesSource === 'on-chain'
            ? 'Held to the rules in your rules account.'
            : 'You have no rules account yet: this transaction also creates it, with the default rules.'}
        </Text>
      </Card>

      <View className="gap-3">
        {user ? (
          <View className="flex-row items-center justify-between gap-3 rounded-xl bg-neutral-100 px-4 py-3 dark:bg-neutral-900">
            <View className="flex-1">
              <Text className="text-sm font-semibold text-neutral-900 dark:text-white">
                {seeker.domain ? `${seeker.domain} · ${shortAddress(user)}` : `Wallet ${shortAddress(user)}`}
              </Text>
              <Text className="text-sm text-neutral-600 dark:text-neutral-300">
                {funds.data
                  ? `${formatUnits(funds.data.lamports, 9)} devnet SOL · ${formatUnits(funds.data.quoteUnits ?? 0n, quoteDecimals)} ${quoteSymbol}`
                  : 'Reading balances…'}
              </Text>
            </View>
            {needsFunds ? null : <Ionicons color="#059669" name="checkmark-circle" size={20} />}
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
        ) : !user ? (
          <Button onPress={() => void connect().catch((error: unknown) => setProblem(problemText(error)))} size="lg">
            Connect wallet
          </Button>
        ) : needsFunds ? (
          <>
            <Text className="text-sm leading-5 text-neutral-600 dark:text-neutral-300">
              {`This wallet needs test funds: devnet SOL for the fee and ${quoteSymbol}, a stand-in for SOL with no value.`}
            </Text>
            <Button isDisabled={claiming} onPress={() => void getFunds()} size="lg">
              {claiming ? 'Sending test funds…' : 'Get test funds'}
            </Button>
          </>
        ) : nothingToSell ? (
          <Text className="text-base text-neutral-600 dark:text-neutral-300">{`This wallet holds no ${scenario.symbol}.`}</Text>
        ) : (
          <Button
            isDisabled={!quote.data || amountIn === 0n}
            onPress={() => void trade()}
            size="lg"
            variant={willReject ? 'danger' : 'primary'}
          >
            {willReject
              ? 'Send it anyway: let the chain decide'
              : side === 'buy'
                ? 'Sign guarded buy'
                : 'Sign guarded exit'}
          </Button>
        )}
      </View>

      <GuardUiModeBanner />
    </ScrollView>
  )
}
