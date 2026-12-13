import './helpers.js';

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { createApp } from '../src/app.js';
import { resetDb } from '../src/db.js';
import { AiRefused } from '../src/engine/gemini.js';
import { sampleDrawing, samplePhoto } from './helpers.js';

let aiCalls = 0;
let refuse = false;
const app = createApp({
  draw: async () => {
    aiCalls++;
    if (refuse) throw new AiRefused('SAFETY');
    return sampleDrawing();
  },
  analyze: async () => ({ subject: 'Rose', category: 'Flowers', portrait: false }),
});

beforeEach(() => {
  resetDb();
  aiCalls = 0;
  refuse = false;
});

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

test('new install gets 3 free AI stencils; the same install keeps its count', async () => {
  const a = await guest();
  assert.equal(a.account.freeLeft, 3);
  await makeStencil(a.token);
  const again = await guest();
  assert.equal(again.account.userId, a.account.userId);
  assert.equal(again.account.freeLeft, 2);
});

test('requests without a session are refused', async () => {
  const res = await app.request('/v1/me');
  assert.equal(res.status, 401);
});

test('free trial: AI stencil is watermarked, costs one free stencil, clean file withheld', async () => {
  const { token } = await guest();
  const { status, body } = await makeStencil(token);
  assert.equal(status, 200);
  assert.equal(body.engine, 'ai');
  assert.equal(body.watermarked, true);
  assert.equal(body.cleanPng, null);
  assert.equal(body.account.freeLeft, 2);
  const unlock = await post(`/v1/stencils/${body.id}/unlock`, token);
  assert.equal(unlock.status, 402);
});

test('AI refusal falls back to the tracer and does not cost a stencil', async () => {
  const { token } = await guest();
  refuse = true;
  const { body } = await makeStencil(token, { portrait: 'true' });
  assert.equal(body.engine, 'tracer');
  assert.equal(body.account.freeLeft, 3);
  assert.ok(body.previewPng.length > 100);
});

test('out of free stencils: tracer preview, AI not called', async () => {
  const { token } = await guest();
  for (let i = 0; i < 3; i++) await makeStencil(token);
  aiCalls = 0;
  const { body } = await makeStencil(token);
  assert.equal(aiCalls, 0);
  assert.equal(body.engine, 'tracer');
  assert.equal(body.watermarked, true);
});

test('subscribing unlocks trial stencils and new stencils come clean, using credits', async () => {
  const { token } = await guest();
  const trial = await makeStencil(token);
  const grant = await post('/v1/dev/grant', token, { plan: 'pro' });
  const { account } = (await grant.json()) as { account: Record<string, any> };
  assert.equal(account.plan, 'pro');
  assert.equal(account.creditsLeft, 100);

  const unlock = await post(`/v1/stencils/${trial.body.id}/unlock`, token);
  assert.equal(unlock.status, 200);
  assert.ok(((await unlock.json()) as { cleanPng: string }).cleanPng.length > 100);

  const { body } = await makeStencil(token);
  assert.equal(body.watermarked, false);
  assert.ok(body.cleanPng);
  assert.equal(body.account.creditsLeft, 99);
});

test('RevenueCat webhooks: purchase, top-up once, renewal resets, expiry ends', async () => {
  const { token, account } = await guest();
  const hook = (event: Record<string, unknown>, auth = 'Bearer hook-secret') =>
    app.request('/v1/webhooks/revenuecat', { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ event }) });
  const me = async () => ((await (await app.request('/v1/me', { headers: { Authorization: `Bearer ${token}` } })).json()) as any).account;

  assert.equal((await hook({ id: 'x', type: 'TEST', app_user_id: account.userId }, 'Bearer wrong')).status, 401);

  await hook({ id: 'e1', type: 'INITIAL_PURCHASE', app_user_id: account.userId, product_id: 'tracery_starter_monthly', expiration_at_ms: Date.now() + 30 * 864e5 });
  assert.equal((await me()).creditsLeft, 25);

  await makeStencil(token);
  assert.equal((await me()).creditsLeft, 24);

  const topup = { id: 'e2', type: 'NON_RENEWING_PURCHASE', app_user_id: account.userId, product_id: 'tracery_topup_10', transaction_id: 'tx1' };
  await hook(topup);
  await hook(topup); // duplicate delivery
  await hook({ ...topup, id: 'e2b' }); // same store transaction, new event id
  assert.equal((await me()).creditsLeft, 34);

  await hook({ id: 'e3', type: 'RENEWAL', app_user_id: account.userId, product_id: 'tracery_starter_monthly' });
  assert.equal((await me()).creditsLeft, 25);

  await hook({ id: 'e4', type: 'PRODUCT_CHANGE', app_user_id: account.userId, product_id: 'tracery_starter_monthly', new_product_id: 'tracery_pro_monthly' });
  assert.equal((await me()).plan, 'pro');
  assert.equal((await me()).creditsLeft, 100);

  await hook({ id: 'e5', type: 'EXPIRATION', app_user_id: account.userId, product_id: 'tracery_pro_monthly' });
  const after = await me();
  assert.equal(after.plan, null);
  assert.equal(after.creditsLeft, 0);
});

test('subject check names the photo', async () => {
  const { token } = await guest();
  const form = new FormData();
  form.append('image', new File([new Uint8Array(await samplePhoto())], 'p.jpg', { type: 'image/jpeg' }));
  const res = await app.request('/v1/analyze', { method: 'POST', body: form, headers: { Authorization: `Bearer ${token}` } });
  assert.deepEqual(await res.json(), { subject: 'Rose', category: 'Flowers', portrait: false });
});

test('deleting the account removes it', async () => {
  const { token } = await guest();
  const del = await app.request('/v1/me', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  assert.equal(del.status, 200);
  assert.equal((await app.request('/v1/me', { headers: { Authorization: `Bearer ${token}` } })).status, 401);
});
