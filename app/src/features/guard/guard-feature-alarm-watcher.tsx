import { useRouter } from 'expo-router'
import { useEffect } from 'react'

import { onAlarmTapped } from '@/features/guard/data-access/notify'
import { useAlarmSync } from '@/features/guard/data-access/use-alarm-sync'
import { ALARMS_HREF, sellHref } from '@/features/guard/util/routes'

/** Runs the rug alarm for the whole app. A tapped alarm opens the guarded exit of its token. */
export function GuardFeatureAlarmWatcher() {
  const router = useRouter()
  const { registry } = useAlarmSync()

  useEffect(
    () =>
      onAlarmTapped(
        ({ cluster, mint }) => {
          const scenario =
            cluster === 'devnet' ? registry?.scenarios.find((item) => item.mirrorMint === mint) : undefined
          router.push(scenario ? sellHref(scenario.realMint) : ALARMS_HREF)
        },
        // An alarm that opened a closed app is routed once the prepared tokens are known.
        !!registry,
      ),
    [registry, router],
  )

  return null
}
