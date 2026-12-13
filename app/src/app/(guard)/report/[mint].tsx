import { useLocalSearchParams } from 'expo-router'

import { GuardFeatureReport } from '@/features/guard/guard-feature-report'

export default function ReportScreen() {
  const { mint } = useLocalSearchParams<{ mint: string }>()
  return <GuardFeatureReport address={mint} />
}
