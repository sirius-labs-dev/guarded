import { useLocalSearchParams } from 'expo-router'

import { GuardFeatureTrade } from '@/features/guard/guard-feature-trade'

export default function SellScreen() {
  const { mint } = useLocalSearchParams<{ mint: string }>()
  return <GuardFeatureTrade mint={mint} side="sell" />
}
