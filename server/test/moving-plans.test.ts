/** Restore purchases on another account, step by step as an artist would do it, through the real routes. */
import './helpers.js';

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { resetDb } from '../src/db.js';
import { sampleDrawing, samplePhoto } from './helpers.js';

const app = createApp({ mailReady: () => true, draw: async () => sampleDrawing() });
const DAY = 864e5;
const T0 = Math.floor(Date.now() / 1000) * 1000;
type Month = { plan: string; tx: string; from: number; to: number };
const STUDIO: Month = { plan: 'studio', tx: '2000001000', from: -0.1, to: 0.9 };

/** The one Apple Account's subscription, and which Tracery account RevenueCat has it under. */
let owner: string | null = null;
let month = STUDIO;
let n = 0;

beforeEach((t) => {
  resetDb();
  owner = null;
  month = STUDIO;
  (config.revenueCat as { readKey: string }).readKey = 'test';
  const date = (d: number) => new Date(T0 + d * DAY).toISOString().replace('.000Z', 'Z');
  (t as any).mock.method(globalThis, 'fetch', async (url: string | URL) => {
    const mine = String(url).endsWith(`/subscribers/${owner}`);
    return Response.json({ subscriber: { non_subscriptions: {}, subscriptions: mine
      ? { [`tracery_${month.plan}_monthly`]: { purchase_date: date(month.from), expires_date: date(month.to), store_transaction_id: month.tx } } : {} } });
  });
});

const json = { 'Content-Type': 'application/json' };
const hook = (event: Record<string, unknown>) =>
  app.request('/v1/webhooks/revenuecat', { method: 'POST', headers: { ...json, Authorization: 'Bearer hook-secret' }, body: JSON.stringify({ event: { id: `m${++n}`, ...event } }) });
const billed = (type: string, id: string, m: Month) =>
  hook({ type, app_user_id: id, product_id: `tracery_${m.plan}_monthly`, transaction_id: m.tx, purchased_at_ms: T0 + m.from * DAY + 512, expiration_at_ms: T0 + m.to * DAY + 512 });

async function account() {
  const res = await app.request('/v1/auth/email/signup', { method: 'POST', headers: json, body: JSON.stringify({ email: `artist${++n}@example.com`, password: 'hunter2hunter2', installId: `phone-${n}-abcdef` }) });
  const { token, account: a } = (await res.json()) as any;
  const id = a.userId as string;
  const auth = { Authorization: `Bearer ${token}` };
  return {
    id,
    me: async () => ((await (await app.request('/v1/me', { headers: auth })).json()) as any).account,
    stencil: async () => {
      const form = new FormData();
      form.append('image', new File([new Uint8Array(await samplePhoto())], 'p.jpg', { type: 'image/jpeg' }));
      return (await app.request('/v1/stencils', { method: 'POST', body: form, headers: auth })).status;
    },
    buy: async () => { owner = id; await billed('INITIAL_PURCHASE', id, month); await app.request('/v1/purchases/sync', { method: 'POST', headers: auth }); },
    /** Restore purchases: RevenueCat moves the subscription here if this Apple Account has one, then the app asks us. */
    restore: async ({ paid = true, messageFirst = false } = {}) => {
      const from = owner;
      if (paid) owner = id;
      const message = async () => { if (paid && from !== id) await hook({ type: 'TRANSFER', transferred_from: [from], transferred_to: [id] }); };
      if (messageFirst) await message();
      const r = await app.request('/v1/purchases/sync', { method: 'POST', headers: auth });
      if (!messageFirst) await message();
      return ((await r.json()) as any).account;
    },
    remove: async () => assert.equal((await app.request('/v1/me', { method: 'DELETE', headers: auth })).status, 200),
  };
}

for (const messageFirst of [true, false]) {
  test(`restoring on a new account takes the plan off the old one, used stencils stay used (store message ${messageFirst ? 'first' : 'last'})`, async () => {
    const a = await account();
    await a.buy();
    assert.equal((await a.me()).creditsLeft, 240);
    for (let i = 0; i < 3; i++) assert.equal(await a.stencil(), 200);
    const b = await account();
    assert.equal((await b.restore({ messageFirst })).creditsLeft, 237);
    const old = await a.me();
    assert.deepEqual([old.plan, old.creditsLeft, old.freeLeft], [null, 0, 3]);
    assert.equal((await a.restore({ messageFirst })).creditsLeft, 237, 'and back');
    assert.equal((await b.me()).plan, null);
  });

  test(`deleting the account and restoring, again and again, never refills it (store message ${messageFirst ? 'first' : 'last'})`, async () => {
    let now = await account();
    await now.buy();
    for (let left = 239; left > 235; left--) {
      assert.equal(await now.stencil(), 200);
      await now.remove();
      now = await account();
      assert.equal((await now.restore({ messageFirst })).creditsLeft, left);
    }
    // The next paid month is full, once, wherever the plan lives by then.
    month = { ...STUDIO, tx: '2000001001', from: 0.9, to: 1.9 };
    await billed('RENEWAL', now.id, month);
    assert.equal((await now.me()).creditsLeft, 240);
    await now.stencil();
    await now.remove();
    now = await account();
    assert.equal((await now.restore({ messageFirst })).creditsLeft, 239);
  });
}

test('someone whose Apple Account never paid gets nothing, and takes nothing', async () => {
  const a = await account();
  await a.buy();
  const stranger = await account();
  const got = await stranger.restore({ paid: false });
  assert.deepEqual([got.plan, got.creditsLeft], [null, 0]);
  assert.equal((await a.me()).creditsLeft, 240);
});
