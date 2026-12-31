/** Restore purchases on another account, step by step as an artist would do it, through the real routes. */
import './helpers.js';

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { resetDb, users } from '../src/db.js';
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
  hook({ type, app_user_id: id, product_id: `tracery_${m.plan}_monthly`, transaction_id: m.tx, original_transaction_id: '2000000999', purchased_at_ms: T0 + m.from * DAY + 512, expiration_at_ms: T0 + m.to * DAY + 512 });

async function account() {
  const res = await app.request('/v1/auth/email/signup', { method: 'POST', headers: json, body: JSON.stringify({ email: `artist${++n}@example.com`, password: 'hunter2hunter2', installId: `phone-${n}-abcdef` }) });
  const email = `artist${n}@example.com`;
  const { token, account: a } = (await res.json()) as any;
  const id = a.userId as string;
  const auth = { Authorization: `Bearer ${token}` };
  return {
    id,
    signIn: async () => ((await (await app.request('/v1/auth/email/login', { method: 'POST', headers: json, body: JSON.stringify({ email, password: 'hunter2hunter2' }) })).json()) as any).account,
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

const UPGRADE: Month = { plan: 'studio', tx: '2000001005', from: -0.05, to: 0.95 };

test('upgrading on another account ends the smaller plan on the first, even if the store never says it moved', async () => {
  for (const [saidMoved, askFirst] of [[true, true], [false, true], [false, false]]) {
    resetDb();
    month = { ...STUDIO, plan: 'pro' };
    const a = await account();
    await a.buy();
    await a.stencil();
    const b = await account();
    month = UPGRADE;
    owner = b.id;
    if (askFirst) await b.restore();
    if (saidMoved) await hook({ type: 'TRANSFER', transferred_from: [a.id], transferred_to: [b.id] });
    await billed('RENEWAL', b.id, UPGRADE);
    assert.deepEqual([(await b.me()).plan, (await b.me()).creditsLeft], ['studio', 240]);
    assert.equal((await a.me()).plan, null);

    const next = { ...UPGRADE, tx: '2000001006', from: 0.95, to: 1.95 };
    month = next;
    await billed('RENEWAL', b.id, next);
    await billed('RENEWAL', b.id, UPGRADE); // late
    assert.equal((await a.me()).plan, null, 'and it does not come back at the renewal');
    assert.equal((await b.me()).creditsLeft, 240);
  }
});

test('it still ends the right account after the plan had been moved by Restore', async () => {
  month = { ...STUDIO, plan: 'pro' };
  const a = await account();
  await a.buy();
  const b = await account();
  await b.restore();
  const c = await account();
  month = UPGRADE;
  owner = c.id;
  await billed('RENEWAL', c.id, UPGRADE);
  await billed('INITIAL_PURCHASE', b.id, { ...STUDIO, plan: 'pro' }); // late
  assert.deepEqual([(await a.me()).plan, (await b.me()).plan, (await c.me()).plan], [null, null, 'studio']);
});

test('another customer with the same plan is left alone', async () => {
  const other = await account();
  await hook({ type: 'INITIAL_PURCHASE', app_user_id: other.id, product_id: 'tracery_pro_monthly', transaction_id: '77', original_transaction_id: '77', purchased_at_ms: T0 - DAY, expiration_at_ms: T0 + DAY });
  const b = await account();
  month = UPGRADE;
  await b.buy();
  assert.equal((await other.me()).plan, 'pro');
});

test('a plan left behind by an old unhandled move does not refill, and ends when its month does', async () => {
  const a = await account();
  users.update(a.id, { plan: 'pro', credits_left: 60, credits_total: 100, period_end: new Date(T0 + 0.05 * DAY).toISOString() });
  const b = await account();
  await b.buy();
  await billed('RENEWAL', b.id, { ...STUDIO, tx: '2000001007', from: 0.9, to: 1.9 });
  assert.deepEqual([(await a.me()).plan, (await a.me()).creditsLeft], ['pro', 60]);
  users.update(a.id, { period_end: new Date(T0 - 0.05 * DAY).toISOString() });
  assert.equal((await a.signIn()).plan, null, 'signing back in is enough');
  assert.equal((await a.me()).plan, null);
});

test('a booked switch to a smaller plan lands on the account that has the plan now', async () => {
  const a = await account();
  users.update(a.id, { plan: 'starter', credits_left: 9, credits_total: 20, topup_left: 10, period_end: new Date(T0 + 0.5 * DAY).toISOString() });
  const b = await account();
  await b.buy();
  await hook({ type: 'PRODUCT_CHANGE', app_user_id: b.id, product_id: 'tracery_studio_monthly', new_product_id: 'tracery_starter_monthly', transaction_id: STUDIO.tx, purchased_at_ms: T0 });
  assert.equal((await b.me()).creditsLeft, 240);
  month = { plan: 'starter', tx: '2000001008', from: 0.9, to: 1.9 };
  await billed('RENEWAL', b.id, month);
  assert.deepEqual([(await b.me()).plan, (await b.me()).creditsLeft], ['starter', 20]);
  assert.equal((await a.me()).creditsLeft, 19, 'the old account is not refilled');
  users.update(a.id, { period_end: new Date(T0 - 0.5 * DAY).toISOString() });
  const after = await a.signIn();
  assert.deepEqual([after.plan, after.freeLeft], [null, 13], 'its bought top-up stays, next to the 3 free ones');
});
