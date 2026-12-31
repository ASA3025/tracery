/** Whoever paid gets their plan, on the account that asks for it, and one payment never fills two accounts. */
import './helpers.js';

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { resetDb, users } from '../src/db.js';

const app = createApp({ mailReady: () => true });
const DAY = 864e5;
const T0 = Math.floor(Date.now() / 1000) * 1000;

/** A stand-in for RevenueCat: what each Tracery account owns right now. */
type Sub = { plan: string; tx: string; from: number; to: number };
let owned: Record<string, Sub[]> = {};
let topups: Record<string, Record<string, unknown>[]> = {};
let down = false;
let n = 0;

beforeEach((t) => {
  resetDb();
  owned = {};
  topups = {};
  down = false;
  (config.revenueCat as { readKey: string }).readKey = 'test';
  (t as any).mock.method(globalThis, 'fetch', async (url: string | URL) => {
    if (down) throw new TypeError('fetch failed');
    const id = decodeURIComponent(String(url).split('/subscribers/')[1]);
    const subscriptions = Object.fromEntries((owned[id] ?? []).map((s) => [`tracery_${s.plan}_monthly`, {
      purchase_date: new Date(T0 + s.from * DAY).toISOString().replace('.000Z', 'Z'),
      expires_date: new Date(T0 + s.to * DAY).toISOString().replace('.000Z', 'Z'),
      store_transaction_id: s.tx,
    }]));
    return Response.json({ subscriber: { subscriptions, non_subscriptions: topups[id] ? { tracery_topup_10: topups[id] } : {} } });
  });
});

async function phone() {
  const res = await app.request('/v1/auth/guest', { method: 'POST', body: JSON.stringify({ installId: `install-${++n}-abcdef` }), headers: { 'Content-Type': 'application/json' } });
  const { token, account } = (await res.json()) as any;
  const call = async (path: string, method = 'GET') => {
    const r = await app.request(path, { method, headers: { Authorization: `Bearer ${token}` } });
    return { status: r.status, body: (await r.json()) as any };
  };
  return {
    id: account.userId as string,
    me: async () => (await call('/v1/me')).body.account,
    sync: () => call('/v1/purchases/sync', 'POST'),
    use: (count: number) => users.update(account.userId, { credits_left: users.get(account.userId)!.credits_left - count }),
  };
}

const hook = async (event: Record<string, unknown>) => {
  const r = await app.request('/v1/webhooks/revenuecat', {
    method: 'POST', headers: { Authorization: 'Bearer hook-secret', 'Content-Type': 'application/json' }, body: JSON.stringify({ event: { id: `ev-${++n}`, ...event } }),
  });
  return { status: r.status, result: ((await r.json()) as any).result };
};
/** The store message about a month. Its times carry milliseconds, unlike the API's. */
const message = (type: string, userId: string, s: Sub) =>
  hook({ type, app_user_id: userId, product_id: `tracery_${s.plan}_monthly`, transaction_id: s.tx, purchased_at_ms: T0 + s.from * DAY + 437, expiration_at_ms: T0 + s.to * DAY + 437 });

const PRO: Sub = { plan: 'pro', tx: '2000001', from: -0.01, to: 1 };

test('Pro bought on a new account, but the store told us about the account that had Starter: Restore fixes it', async () => {
  const old = await phone();
  const fresh = await phone();
  const starter = { plan: 'starter', tx: '2000000', from: -3, to: 0 };
  await message('INITIAL_PURCHASE', old.id, starter);
  await message('RENEWAL', old.id, PRO); // the connection dropped, so this is all RevenueCat knew
  assert.equal((await fresh.me()).plan, null);

  owned = { [fresh.id]: [PRO] };
  const { body } = await fresh.sync();
  assert.equal(body.account.plan, 'pro');
  assert.equal(body.account.creditsLeft, 100);
  assert.equal((await old.me()).plan, null, 'one payment, one account');
});

test('the transfer message alone moves the plan, with what is left of it', async () => {
  const a = await phone();
  const b = await phone();
  await message('INITIAL_PURCHASE', a.id, PRO);
  a.use(30);
  owned = { [b.id]: [PRO] };
  assert.equal((await hook({ type: 'TRANSFER', transferred_from: [a.id], transferred_to: [b.id] })).result, 'ok');
  assert.equal((await a.me()).plan, null);
  assert.equal((await b.me()).creditsLeft, 70);

  // Back and forth never refills it.
  b.use(20);
  owned = { [a.id]: [PRO] };
  await a.sync();
  assert.equal((await a.me()).creditsLeft, 50);
  assert.equal((await b.me()).plan, null);
  // Nor does a late message naming either account.
  await message('RENEWAL', b.id, PRO);
  await message('RENEWAL', a.id, PRO);
  await message('EXPIRATION', b.id, PRO);
  assert.equal((await b.me()).plan, null);
  assert.equal((await a.me()).creditsLeft, 50);

  // The next month is a full one.
  await message('RENEWAL', a.id, { ...PRO, tx: '2000002', from: 1, to: 2 });
  assert.equal((await a.me()).creditsLeft, 100);
});

test('the losing account looked up first still hands over only what was left', async () => {
  const a = await phone();
  const b = await phone();
  await message('INITIAL_PURCHASE', a.id, PRO);
  a.use(90);
  owned = { [b.id]: [PRO] };
  await a.sync();
  assert.equal((await a.me()).plan, null);
  await b.sync();
  assert.equal((await b.me()).creditsLeft, 10);
});

test('deleting the account and restoring on a new one keeps the count', async () => {
  const a = await phone();
  const b = await phone();
  await message('INITIAL_PURCHASE', a.id, PRO);
  a.use(60);
  users.delete(a.id);
  owned = { [b.id]: [PRO] };
  await b.sync();
  assert.equal((await b.me()).creditsLeft, 40);
});

test('buying, the check after it, Buy again, Restore and the store message make one month', async () => {
  for (const messageFirst of [true, false]) {
    const a = await phone();
    const sub = { ...PRO, tx: `30${n}` };
    owned = { [a.id]: [sub] };
    if (messageFirst) await message('INITIAL_PURCHASE', a.id, sub);
    await a.sync();
    a.use(1);
    await a.sync();
    if (!messageFirst) await message('INITIAL_PURCHASE', a.id, sub);
    await a.sync();
    assert.equal((await a.me()).creditsLeft, 99);
  }
});

test('a subscriber from before transactions were kept is not refilled by Restore', async () => {
  const a = await phone();
  users.update(a.id, { plan: 'pro', credits_left: 7, credits_total: 100, period_end: new Date(T0 + PRO.to * DAY + 437).toISOString() });
  owned = { [a.id]: [PRO] };
  await a.sync();
  assert.equal((await a.me()).creditsLeft, 7);
});

test('an upgrade found by the check gives the new plan in full, once', async () => {
  const a = await phone();
  const starter = { plan: 'starter', tx: '41', from: -2, to: 28 };
  await message('INITIAL_PURCHASE', a.id, starter);
  a.use(5);
  owned = { [a.id]: [starter, { ...PRO, tx: '42', to: 27 }] };
  assert.equal((await a.sync()).body.account.creditsLeft, 100);
  a.use(1);
  await message('RENEWAL', a.id, { ...PRO, tx: '42', to: 27 });
  assert.equal((await a.me()).creditsLeft, 99);
  assert.equal((await a.me()).plan, 'pro');
});

test('top-ups are added once, and one we cannot match is left to the store message', async () => {
  const a = await phone();
  await hook({ type: 'NON_RENEWING_PURCHASE', app_user_id: a.id, product_id: 'tracery_topup_10', transaction_id: '900' });
  topups = { [a.id]: [{ id: 'rc1', store_transaction_id: 900 }, { id: 'rc2' }, { id: 'rc3', store_transaction_id: '901' }] };
  await a.sync();
  await a.sync();
  assert.equal(users.get(a.id)!.topup_left, 20);
});

test('when RevenueCat cannot be reached nothing is taken away, and the message is asked for again', async () => {
  const a = await phone();
  const b = await phone();
  await message('INITIAL_PURCHASE', a.id, PRO);
  owned = { [b.id]: [PRO] };
  down = true;
  const { status, body } = await b.sync();
  assert.equal(status, 503);
  assert.match(body.error, /won’t be charged again/);
  const event = { id: 'move', type: 'TRANSFER', transferred_from: [a.id], transferred_to: [b.id] };
  assert.equal((await hook(event)).status, 500);
  assert.equal((await a.me()).plan, 'pro');
  down = false;
  assert.equal((await hook(event)).result, 'ok');
  assert.equal((await b.me()).plan, 'pro');
});

test('a month that ran out with no message is looked up when the app opens', async () => {
  const a = await phone();
  users.update(a.id, { plan: 'pro', credits_left: 3, credits_total: 100, period_end: new Date(T0 - DAY).toISOString() });
  down = true;
  assert.equal((await a.me()).plan, 'pro', 'not taken away by an outage');
  down = false;
  owned = { [a.id]: [{ ...PRO, tx: '51' }] };
  assert.equal((await a.me()).creditsLeft, 100, 'renewed');
  users.update(a.id, { period_end: new Date(T0 - DAY).toISOString() });
  owned = {};
  assert.equal((await a.me()).plan, null, 'ended');
});
