import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { ALARM_CHANNEL, isExpoPushToken, sendExpoPush } from '../src/push.js';

test('pushes go to the app’s alarm channel, with high priority', async () => {
  let sent: any[] = [];
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ data: sent.map(() => ({ status: 'ok' })) }), { status: 200 });
  }) as typeof fetch;
  const result = await sendExpoPush([{ to: 'ExponentPushToken[abc]', title: 't', body: 'b' }], fakeFetch);
  assert.deepEqual(result, { sent: 1, failed: 0 });
  assert.equal(sent[0].channelId, ALARM_CHANNEL);
  assert.equal(sent[0].priority, 'high');
});

test('the channel name equals the one the app creates', () => {
  const app = readFileSync(new URL('../../app/src/features/guard/data-access/notify.ts', import.meta.url), 'utf8');
  assert.match(app, new RegExp(`export const ALARM_CHANNEL = '${ALARM_CHANNEL}'`));
});

test('only Expo push tokens are accepted', () => {
  assert.equal(isExpoPushToken('ExponentPushToken[xYz_1-2]'), true);
  assert.equal(isExpoPushToken('ExpoPushToken[abc]'), true);
  assert.equal(isExpoPushToken('fcm:abc'), false);
  assert.equal(isExpoPushToken(42), false);
});
