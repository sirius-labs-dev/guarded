import { useLocalSearchParams } from 'expo-router'

import { GuardFeatureResult } from '@/features/guard/guard-feature-result'

export default function ResultScreen() {
  const { signature } = useLocalSearchParams<{ signature: string }>()
  return <GuardFeatureResult signature={signature} />
}
