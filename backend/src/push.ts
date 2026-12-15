// Sends push notifications through Expo's push service.

/** The app's Android notification channel for alarms (app/src/features/guard/data-access/notify.ts). */
export const ALARM_CHANNEL = 'rug-alarms';

export type PushMessage = { to: string; title: string; body: string; data?: Record<string, unknown> };

export const isExpoPushToken = (value: unknown): value is string =>
  typeof value === 'string' && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/.test(value);

export async function sendExpoPush(messages: PushMessage[], fetchImpl: typeof fetch = fetch): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100).map((m) => ({ ...m, sound: 'default', priority: 'high', channelId: ALARM_CHANNEL }));
    try {
      const response = await fetchImpl('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(10_000),
      });
      const body: any = await response.json().catch(() => null);
      const tickets: any[] = Array.isArray(body?.data) ? body.data : [];
      const ok = response.ok ? tickets.filter((t) => t.status === 'ok').length : 0;
      sent += ok;
      failed += batch.length - ok;
    } catch {
      failed += batch.length;
    }
  }
  return { sent, failed };
}
