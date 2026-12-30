/** The monthly allowance: refilled once per paid month, and by nothing else. */
import './helpers.js';

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { resetDb, users } from '../src/db.js';
import { sampleDrawing, samplePhoto } from './helpers.js';

const app = createApp({ draw: async () => sampleDrawing(), mailReady: () => true });

beforeEach(resetDb);

const postJson = (path: string, body: unknown) =>
  app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

async function guest(installId = 'install-123456') {
  const res = await app.request('/v1/auth/guest', { method: 'POST', body: JSON.stringify({ installId }), headers: { 'Content-Type': 'application/json' } });
  assert.equal(res.status, 200);
  return (await res.json()) as { token: string; account: Record<string, any> };
}

async function makeStencil(token: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.append('image', new File([new Uint8Array(await samplePhoto())], 'photo.jpg', { type: 'image/jpeg' }));
  for (const [k, v] of Object.entries({ style: 'outline', weight: 'Medium', portrait: 'false', ...fields })) form.append(k, v);
  const res = await app.request('/v1/stencils', { method: 'POST', body: form, headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

const post = (path: string, token: string, body?: unknown) =>
  app.request(path, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

/** A guest plus helpers for sending store messages about them. Times are in days from now. */
async function subscriber() {
  const { token, account } = await guest();
  const t0 = Date.now();
  let n = 0;
  const send = async (type: string, from: number, to: number, plan = 'starter', extra: Record<string, unknown> = {}) => {
    const event = { id: `${account.userId}-${++n}`, type, app_user_id: account.userId, product_id: `tracery_${plan}_monthly`, purchased_at_ms: t0 + from * 864e5, expiration_at_ms: t0 + to * 864e5, ...extra };
    const res = await app.request('/v1/webhooks/revenuecat', { method: 'POST', headers: { Authorization: 'Bearer hook-secret', 'Content-Type': 'application/json' }, body: JSON.stringify({ event }) });
    return ((await res.json()) as any).result;
  };
  const me = async () => ((await (await app.request('/v1/me', { headers: { Authorization: `Bearer ${token}` } })).json()) as any).account;
  return { token, account, send, me };
}

test('a paid month refills the allowance once, whatever else happens', async () => {
  const { token, account, send, me } = await subscriber();
  await send('INITIAL_PURCHASE', 0, 30);
  await send('NON_RENEWING_PURCHASE', 1, 1, 'starter', { product_id: 'tracery_topup_10', transaction_id: 'tx-once' });
  await makeStencil(token);
  await makeStencil(token);
  assert.equal((await me()).creditsLeft, 28);

  await send('INITIAL_PURCHASE', 0, 30); // the same month again under new event ids
  await send('RENEWAL', 0, 30);
  assert.equal((await me()).creditsLeft, 28, 'a second message about the same month');

  for (let i = 0; i < 3; i++) await me(); // opening the app
  await postJson('/v1/auth/email/signup', { email: 'once@example.com', password: 'hunter2hunter2', installId: 'nobody-here-1' });
  await post('/v1/purchases/sync', token, {}); // Restore purchases
  users.update(account.userId, { period_end: new Date(Date.now() - 864e5).toISOString() });
  assert.equal((await me()).creditsLeft, 28, 'opening, restoring or a date going by');

  await send('RENEWAL', 30, 60);
  assert.equal((await me()).creditsLeft, 30, 'the next paid month: 20 again, plus the 10 bought');
  await makeStencil(token);
  await send('RENEWAL', 0, 30); // last month's message, late
  assert.equal((await me()).creditsLeft, 29);
  assert.equal((await me()).resetsAt.slice(0, 10), new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10));
});

test('the check straight after buying and the store message about it count as one refill', async (t) => {
  const { token, send, me } = await subscriber();
  const now = Date.now();
  const key = config.revenueCat as { secretKey: string };
  const before = key.secretKey;
  key.secretKey = 'sk_test';
  t.after(() => void (key.secretKey = before));
  const day = (n: number) => new Date(now + n * 864e5).toISOString();
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ subscriber: { subscriptions: { tracery_starter_monthly: { purchase_date: day(-1), expires_date: day(29) } } } }));
  await post('/v1/purchases/sync', token, {});
  assert.equal((await me()).creditsLeft, 20);
  await makeStencil(token);
  await send('INITIAL_PURCHASE', 0, 29, 'starter', { purchased_at_ms: now - 864e5 });
  await post('/v1/purchases/sync', token, {});
  assert.equal((await me()).creditsLeft, 19);
});

test('signing out and back in does not refill the month', async () => {
  const installId = 'install-signout-1';
  const up = (await (await postJson('/v1/auth/email/signup', { email: 'again@example.com', password: 'hunter2hunter2', installId })).json()) as any;
  users.update(up.account.userId, { plan: 'starter', credits_left: 7, credits_total: 20, topup_left: 4 });
  await postJson('/v1/auth/guest', { installId });
  const back = (await (await postJson('/v1/auth/email/login', { email: 'again@example.com', password: 'hunter2hunter2', installId })).json()) as any;
  assert.equal(back.account.creditsLeft, 11);
});

test('a late message about an old month does not end or restart a plan', async () => {
  const { token, send, me } = await subscriber();
  await send('INITIAL_PURCHASE', 0, 30);
  await send('RENEWAL', 30, 60);
  await makeStencil(token);
  await send('EXPIRATION', 0, 30);
  await send('UNCANCELLATION', 0, 30);
  assert.equal((await me()).plan, 'starter');
  assert.equal((await me()).creditsLeft, 19);

  await send('EXPIRATION', 60, 90); // overtook its own renewal
  assert.equal((await me()).plan, null);
  await send('RENEWAL', 60, 90);
  assert.equal((await me()).plan, null, 'that month is already over');

  await send('INITIAL_PURCHASE', 95, 125);
  assert.equal((await me()).creditsLeft, 20, 'subscribing again is a new paid month');
});

test('an upgrade starts a new paid month, even when a short February makes it end sooner', async () => {
  const { token, send, me } = await subscriber();
  await send('INITIAL_PURCHASE', 0, 31);
  await makeStencil(token);
  await send('RENEWAL', 2, 30.9, 'pro');
  assert.equal((await me()).plan, 'pro');
  assert.equal((await me()).creditsLeft, 100);
  await send('EXPIRATION', 0, 2); // the old plan ending
  assert.equal((await me()).plan, 'pro');
  await makeStencil(token);
  await send('PRODUCT_CHANGE', 2, 30.9, 'pro', { new_product_id: 'tracery_starter_monthly' });
  assert.equal((await me()).creditsLeft, 99, 'a downgrade waits for the next month');
  await send('RENEWAL', 31, 61);
  assert.equal((await me()).creditsLeft, 20);
});
