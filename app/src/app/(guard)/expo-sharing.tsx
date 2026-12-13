import { GuardFeatureShare } from '@/features/guard/guard-feature-share'

// Android's Share sheet opens guarded://expo-sharing (see the expo-sharing plugin in app.json).
export default function IncomingShareScreen() {
  return <GuardFeatureShare />
}
