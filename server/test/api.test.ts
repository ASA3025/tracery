import './helpers.js';

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { createApp } from '../src/app.js';
import { getDb, migrate, resetDb, trials, users } from '../src/db.js';
import { AiRefused } from '../src/engine/gemini.js';
import { sampleDrawing, samplePhoto } from './helpers.js';

let aiCalls = 0;
const sent: { to: string; text: string }[] = [];
let refuse = false;
const app = createApp({
  draw: async () => {
    aiCalls++;
    if (refuse) throw new AiRefused('SAFETY');
    return sampleDrawing();
  },
  analyze: async () => ({ subject: 'Rose', category: 'Flowers', portrait: false }),
  mail: async (to, { text }) => {
    sent.push({ to, text });
  },
  mailReady: () => true,
});

const postJson = (path: string, body: unknown) =>
  app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  resetDb();
  aiCalls = 0;
  refuse = false;
  sent.length = 0;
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

test('AI refusal is retried once, then reported honestly without charging', async () => {
  const { token } = await guest();
  refuse = true;
  const { status, body } = await makeStencil(token, { portrait: 'true' });
  assert.equal(status, 503);
  assert.equal(body.code, 'ai_failed');
  assert.ok(aiCalls >= 2);
  const me = await app.request('/v1/me', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(((await me.json()) as any).account.freeLeft, 3);
});

test('out of free stencils: no stencil, AI not called, told to pick a plan', async () => {
  const { token } = await guest();
  for (let i = 0; i < 3; i++) await makeStencil(token);
  aiCalls = 0;
  const { status, body } = await makeStencil(token);
  assert.equal(aiCalls, 0);
  assert.equal(status, 402);
  assert.equal(body.code, 'no_credits');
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
  assert.equal((await me()).creditsLeft, 20);

  await makeStencil(token);
  assert.equal((await me()).creditsLeft, 19);

  const topup = { id: 'e2', type: 'NON_RENEWING_PURCHASE', app_user_id: account.userId, product_id: 'tracery_topup_10', transaction_id: 'tx1' };
  await hook(topup);
  await hook(topup); // duplicate delivery
  await hook({ ...topup, id: 'e2b' }); // same store transaction, new event id
  assert.equal((await me()).creditsLeft, 29);
  assert.equal((await me()).creditsTotal, 30);

  await hook({ id: 'e3', type: 'RENEWAL', app_user_id: account.userId, product_id: 'tracery_starter_monthly' });
  assert.equal((await me()).creditsLeft, 30, 'the monthly 20 reset, the 10 bought ones stay');

  await makeStencil(token);
  await hook({ id: 'e3b', type: 'CANCELLATION', app_user_id: account.userId, product_id: 'tracery_starter_monthly' });
  await hook({ id: 'e3c', type: 'UNCANCELLATION', app_user_id: account.userId, product_id: 'tracery_starter_monthly', expiration_at_ms: Date.now() + 864e5 });
  assert.equal((await me()).creditsLeft, 29, 'cancelling and un-cancelling does not refill the month');

  // Upgrade: the store sends the change and a renewal onto the new plan together.
  await hook({ id: 'e4', type: 'PRODUCT_CHANGE', app_user_id: account.userId, product_id: 'tracery_starter_monthly', new_product_id: 'tracery_pro_monthly' });
  await hook({ id: 'e4b', type: 'RENEWAL', app_user_id: account.userId, product_id: 'tracery_pro_monthly' });
  assert.equal((await me()).plan, 'pro');
  assert.equal((await me()).creditsLeft, 110);

  // Downgrade: Pro has been paid for, so it stays until the renewal.
  await hook({ id: 'e4c', type: 'PRODUCT_CHANGE', app_user_id: account.userId, product_id: 'tracery_pro_monthly', new_product_id: 'tracery_starter_monthly' });
  assert.equal((await me()).plan, 'pro');
  assert.equal((await me()).creditsLeft, 110);

  await hook({ id: 'e5', type: 'EXPIRATION', app_user_id: account.userId, product_id: 'tracery_pro_monthly' });
  const after = await me();
  assert.equal(after.plan, null);
  assert.equal(after.creditsLeft, 0);
  assert.equal(after.freeLeft, 13, 'bought stencils outlive the plan');
  const { body } = await makeStencil(token);
  assert.ok(body.cleanPng, 'a bought stencil is clean even without a plan');
  assert.equal(body.account.freeLeft, 12);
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

test('email sign-up upgrades the guest account; sign-in finds it again', async () => {
  const g = await guest('install-email-1');
  const up = await postJson('/v1/auth/email/signup', { email: ' Ink@Example.com ', password: 'hunter2hunter2', installId: 'install-email-1' });
  assert.equal(up.status, 200);
  const upBody = (await up.json()) as any;
  assert.equal(upBody.account.userId, g.account.userId);
  assert.equal(upBody.account.email, 'ink@example.com');

  const again = await postJson('/v1/auth/email/signup', { email: 'ink@example.com', password: 'another-password' });
  assert.equal(again.status, 409);

  const wrong = await postJson('/v1/auth/email/login', { email: 'ink@example.com', password: 'nope-nope-nope' });
  assert.equal(wrong.status, 401);
  const right = await postJson('/v1/auth/email/login', { email: 'INK@example.com', password: 'hunter2hunter2' });
  assert.equal(right.status, 200);
  assert.equal(((await right.json()) as any).account.userId, g.account.userId);

  const short = await postJson('/v1/auth/email/signup', { email: 'b@example.com', password: 'short' });
  assert.equal(short.status, 400);
});

test('password reset by emailed code', async () => {
  await postJson('/v1/auth/email/signup', { email: 'r@example.com', password: 'first-password' });
  assert.equal((await postJson('/v1/auth/email/forgot', { email: 'nobody@example.com' })).status, 200);
  assert.match(sent.shift()!.text, /couldn’t find an account/);
  assert.equal((await postJson('/v1/auth/email/forgot', { email: 'r@example.com' })).status, 200);
  const code = /(\d{6})/.exec(sent[0]!.text)![1]!;
  const bad = await postJson('/v1/auth/email/reset', { email: 'r@example.com', code: code === '000000' ? '111111' : '000000', password: 'second-password' });
  assert.equal(bad.status, 401);
  const ok = await postJson('/v1/auth/email/reset', { email: 'r@example.com', code, password: 'second-password' });
  assert.equal(ok.status, 200);
  assert.equal((await postJson('/v1/auth/email/reset', { email: 'r@example.com', code, password: 'third-password' })).status, 401);
  assert.equal((await postJson('/v1/auth/email/login', { email: 'r@example.com', password: 'first-password' })).status, 401);
  assert.equal((await postJson('/v1/auth/email/login', { email: 'r@example.com', password: 'second-password' })).status, 200);
});

test('changing the password needs the current one', async () => {
  const email = 'change@example.com';
  const up = (await (await postJson('/v1/auth/email/signup', { email, password: 'first-password' })).json()) as any;
  assert.equal(up.account.hasPassword, true);
  assert.equal((await postJson('/v1/me/password', { current: 'first-password', password: 'second-password' })).status, 401, 'no session');
  await postJson('/v1/auth/email/forgot', { email });
  const code = /(\d{6})/.exec(sent[0]!.text)![1]!;
  const change = (current: string, password: string) => post('/v1/me/password', up.token, { current, password });
  assert.equal((await change('wrong-password', 'second-password')).status, 403);
  assert.equal((await change('first-password', 'short')).status, 400);
  assert.equal((await postJson('/v1/auth/email/login', { email, password: 'first-password' })).status, 200, 'nothing changed yet');
  assert.equal((await change('first-password', 'second-password')).status, 200);
  assert.equal((await postJson('/v1/auth/email/login', { email, password: 'first-password' })).status, 401);
  assert.equal((await postJson('/v1/auth/email/login', { email, password: 'second-password' })).status, 200);
  assert.equal((await postJson('/v1/auth/email/reset', { email, code, password: 'third-password' })).status, 401, 'an older reset code no longer works');
  for (let i = 0; i < 10; i++) await change('wrong-password', 'third-password');
  assert.equal((await change('second-password', 'third-password')).status, 429);
});

test('Apple and Google accounts show their email and have no password to change', async () => {
  const g = await guest('install-google-1');
  assert.equal(g.account.hasPassword, false);
  assert.equal(g.account.email, null);
  getDb().prepare('UPDATE users SET google_sub = ?, identity_email = ? WHERE id = ?').run('google-1', 'artist@example.com', g.account.userId);
  const { account } = (await (await app.request('/v1/me', { headers: { Authorization: `Bearer ${g.token}` } })).json()) as any;
  assert.equal(account.email, 'artist@example.com');
  assert.equal(account.hasPassword, false);
  assert.equal((await post('/v1/me/password', g.token, { current: '', password: 'second-password' })).status, 409);
});

test('forgot password on a Google or Apple account sets a first password for that same account', async () => {
  const { users } = await import('../src/db.js');
  for (const [email, sub, name] of [['goog@example.com', { google_sub: 'g-1' }, 'Google'], ['app@example.com', { apple_sub: 'a-1' }, 'Apple']] as const) {
    const u = users.update(users.create(sub).id, { identity_email: email });
    assert.equal((await postJson('/v1/auth/email/forgot', { email })).status, 200);
    const mail = sent.pop()!;
    assert.equal(mail.to, email);
    assert.match(mail.text, new RegExp(`signs in with ${name}`));
    const code = /(\d{6})/.exec(mail.text)![1]!;
    assert.equal((await postJson('/v1/auth/email/reset', { email, code: 'nope', password: 'my-password' })).status, 401);
    assert.equal(users.get(u.id)!.email, null, 'a wrong code changes nothing');
    assert.equal((await postJson('/v1/auth/email/reset', { email, code, password: 'my-password' })).status, 200);
    const login = await postJson('/v1/auth/email/login', { email, password: 'my-password' });
    assert.equal(((await login.json()) as any).account.userId, u.id);
    assert.equal((users.get(u.id)! as any)[Object.keys(sub)[0]!], Object.values(sub)[0], 'still opens with the provider');
  }
});

test('with both an Apple and a Google account on one address, the paid one gets the password', async () => {
  const { users } = await import('../src/db.js');
  const paid = users.update(users.create({ google_sub: 'g-3' }).id, { identity_email: 'two@example.com', plan: 'pro' });
  users.update(users.create({ apple_sub: 'a-3' }).id, { identity_email: 'two@example.com' });
  assert.equal(users.byIdentityEmail('two@example.com')!.id, paid.id);
});

test('an email account wins over a Google account with the same address', async () => {
  const { users } = await import('../src/db.js');
  const g = users.update(users.create({ google_sub: 'g-2' }).id, { identity_email: 'both@example.com' });
  await postJson('/v1/auth/email/signup', { email: 'both@example.com', password: 'first-password' });
  await postJson('/v1/auth/email/forgot', { email: 'both@example.com' });
  const code = /(\d{6})/.exec(sent[0]!.text)![1]!;
  const ok = await postJson('/v1/auth/email/reset', { email: 'both@example.com', code, password: 'second-password' });
  assert.notEqual(((await ok.json()) as any).account.userId, g.id);
  assert.equal(users.get(g.id)!.password_hash, null);
});

test('sign-up by emailed code: no account until the right code comes back, once', async () => {
  const me = { email: 'New@Example.com', password: 'first-password', installId: 'install-code-1' };
  const g = await guest('install-code-1');
  assert.equal((await postJson('/v1/auth/email/signup/code', me)).status, 200);
  assert.equal(sent[0]!.to, 'new@example.com');
  assert.equal((await postJson('/v1/auth/email/login', me)).status, 401, 'no account yet');
  const code = /(\d{6})/.exec(sent[0]!.text)![1]!;
  assert.equal((await postJson('/v1/auth/email/signup', { ...me, code: code === '000000' ? '111111' : '000000' })).status, 401);
  assert.equal((await postJson('/v1/auth/email/signup', { ...me, code: '' })).status, 401, 'an empty code is a wrong code, not an old app');
  assert.equal((await postJson('/v1/auth/email/signup', { ...me, email: 'other@example.com', code })).status, 401, 'the code belongs to one address');
  const ok = await postJson('/v1/auth/email/signup', { ...me, code });
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as any).account.userId, g.account.userId, 'upgrades the guest on this phone');
  assert.equal((await postJson('/v1/auth/email/signup/code', me)).status, 409);
  assert.equal((await postJson('/v1/auth/email/signup', { ...me, code })).status, 409);
  assert.equal((await postJson('/v1/auth/email/login', me)).status, 200);
});

test('sign-up codes: only the newest works, it expires, and guesses run out', async (t) => {
  const me = { email: 'late@example.com', password: 'first-password' };
  const codeOf = (i: number) => /(\d{6})/.exec(sent[i]!.text)![1]!;
  await postJson('/v1/auth/email/signup/code', me);
  await postJson('/v1/auth/email/signup/code', me);
  if (codeOf(0) !== codeOf(1)) assert.equal((await postJson('/v1/auth/email/signup', { ...me, code: codeOf(0) })).status, 401);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 16 * 60_000);
  assert.equal((await postJson('/v1/auth/email/signup', { ...me, code: codeOf(1) })).status, 401, 'expired');
  await postJson('/v1/auth/email/signup/code', me);
  for (let i = 0; i < 10; i++) await postJson('/v1/auth/email/signup', { ...me, code: 'nope' });
  assert.equal((await postJson('/v1/auth/email/signup', { ...me, code: codeOf(2) })).status, 429);
});

test('one connection can only ask for 20 sign-up codes an hour', async () => {
  const ask = (i: number, ip: string) =>
    app.request('/v1/auth/email/signup/code', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify({ email: `ip${i}@example.com`, password: 'first-password' }) });
  for (let i = 0; i < 20; i++) assert.equal((await ask(i, '203.0.113.5')).status, 200);
  assert.equal((await ask(20, '203.0.113.5')).status, 429);
  assert.equal((await ask(21, '203.0.113.6')).status, 200);
});

test('app builds from before codes can sign up until REQUIRE_SIGNUP_CODE is on', async () => {
  const { config } = await import('../src/config.js');
  assert.equal((await postJson('/v1/auth/email/signup', { email: 'old1@example.com', password: 'first-password' })).status, 200);
  config.requireSignupCode = true;
  try {
    assert.equal((await postJson('/v1/auth/email/signup', { email: 'old2@example.com', password: 'first-password' })).status, 426);
  } finally {
    config.requireSignupCode = false;
  }
});

test('reset codes are limited per email, whether or not it has an account', async () => {
  await postJson('/v1/auth/email/signup', { email: 'flood@example.com', password: 'first-password' });
  for (const email of ['flood@example.com', 'no-account@example.com']) {
    for (let i = 0; i < 3; i++) assert.equal((await postJson('/v1/auth/email/forgot', { email })).status, 200);
    assert.equal((await postJson('/v1/auth/email/forgot', { email })).status, 429);
  }
  assert.equal(sent.length, 6);
});

test('too many wrong passwords are slowed down', async () => {
  await postJson('/v1/auth/email/signup', { email: 'l@example.com', password: 'right-password' });
  for (let i = 0; i < 10; i++) await postJson('/v1/auth/email/login', { email: 'l@example.com', password: 'wrong-password' });
  assert.equal((await postJson('/v1/auth/email/login', { email: 'l@example.com', password: 'right-password' })).status, 429);
});

test('waitlist emails get their bonus free stencils once, even after deleting the account', async () => {
  const { config } = await import('../src/config.js');
  config.waitlistEmails.add('fan@example.com');
  try {
    const first = await postJson('/v1/auth/email/signup', { email: 'Fan@Example.com', password: 'hunter2hunter2', installId: 'install-wait-1' });
    const a = (await first.json()) as { token: string; account: Record<string, any> };
    assert.equal(a.account.freeLeft, config.freeAiStencils + config.waitlistBonus);

    const del = await app.request('/v1/me', { method: 'DELETE', headers: { Authorization: `Bearer ${a.token}` } });
    assert.equal(del.status, 200);
    const again = (await (await postJson('/v1/auth/email/signup', { email: 'fan@example.com', password: 'hunter2hunter2' })).json()) as { account: Record<string, any> };
    assert.equal(again.account.freeLeft, config.freeAiStencils);

    const other = (await (await postJson('/v1/auth/email/signup', { email: 'nobody@example.com', password: 'hunter2hunter2' })).json()) as { account: Record<string, any> };
    assert.equal(other.account.freeLeft, config.freeAiStencils);
  } finally {
    config.waitlistEmails.delete('fan@example.com');
  }
});

test('tester accounts (TESTER_EMAILS / TESTER_USER_IDS) get unlimited clean stencils; others stay on 3 free', async () => {
  const { config } = await import('../src/config.js');
  config.testerEmails.add('owner@example.com');
  try {
    const up = await postJson('/v1/auth/email/signup', { email: 'Owner@Example.com', password: 'hunter2hunter2', installId: 'install-tester-1' });
    const t = (await up.json()) as { token: string; account: Record<string, any> };
    assert.ok(t.account.plan, 'tester shows as unlocked in the app');
    assert.ok(t.account.creditsLeft > 1000);
    for (let i = 0; i < config.freeAiStencils + 3; i++) {
      const s = await makeStencil(t.token);
      assert.equal(s.status, 200);
      assert.equal(s.body.watermarked, false);
      assert.ok(s.body.cleanPng);
    }
    const me = (await (await app.request('/v1/me', { headers: { Authorization: `Bearer ${t.token}` } })).json()) as any;
    assert.ok(me.account.creditsLeft > 1000);

    // A normal account is unchanged.
    const g = await guest('install-not-tester');
    assert.equal(g.account.plan, null);
    for (let i = 0; i < config.freeAiStencils; i++) assert.equal((await makeStencil(g.token)).status, 200);
    assert.equal((await makeStencil(g.token)).status, 402);

    // A tester by user id.
    config.testerUserIds.add(g.account.userId);
    const unlocked = await makeStencil(g.token);
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.body.watermarked, false);
    config.testerUserIds.delete(g.account.userId);
    assert.equal((await makeStencil(g.token)).status, 402);
  } finally {
    config.testerEmails.delete('owner@example.com');
  }
});

test('after signing out, "continue without an account" gives a fresh guest, not the signed-in account', async () => {
  const g = await guest('install-signout-1');
  const up = (await (await postJson('/v1/auth/email/signup', { email: 'out@example.com', password: 'hunter2hunter2', installId: 'install-signout-1' })).json()) as { token: string; account: Record<string, any> };
  assert.equal(up.account.userId, g.account.userId); // the guest was upgraded
  // An expired session on the same phone still resumes the real account.
  const resumed = (await (await postJson('/v1/auth/guest', { installId: 'install-signout-1', resume: true })).json()) as { account: Record<string, any> };
  assert.equal(resumed.account.userId, up.account.userId);

  // Opening the app renews the session, so it doesn't run out for people who use it.
  const opened = (await (await app.request('/v1/me', { headers: { Authorization: `Bearer ${up.token}` } })).json()) as { token: string };
  assert.equal((await app.request('/v1/me', { headers: { Authorization: `Bearer ${opened.token}` } })).status, 200);
  // Signed out, then "Continue without an account": a new guest, with this phone's free trial already used.
  const fresh = await guest('install-signout-1');
  assert.notEqual(fresh.account.userId, up.account.userId);
  assert.equal(fresh.account.freeLeft, 0);
  assert.equal((await guest('install-signout-1')).account.userId, fresh.account.userId);
  // Signing in again still finds the real account.
  const back = (await (await postJson('/v1/auth/email/login', { email: 'out@example.com', password: 'hunter2hunter2' })).json()) as { account: Record<string, any> };
  assert.equal(back.account.userId, up.account.userId);
});

/** A phone whose trial went to an account that then signed out: the next guest on it starts with none. */
async function signedOutPhone(installId: string, email: string) {
  await guest(installId);
  await postJson('/v1/auth/email/signup', { email, password: 'hunter2hunter2', installId });
  return guest(installId);
}

test('a new account made on a signed-out phone gets its own 3 free stencils', async () => {
  const g = await signedOutPhone('install-second-1', 'first@example.com');
  assert.equal(g.account.freeLeft, 0);
  const res = await postJson('/v1/auth/email/signup', { email: 'second@example.com', password: 'hunter2hunter2', installId: 'install-second-1' });
  const up = (await res.json()) as { token: string; account: Record<string, any> };
  assert.equal(up.account.userId, g.account.userId);
  assert.equal(up.account.freeLeft, 3);
  // Used up, signed out and signed back in: still used up. Guests on this phone still get none.
  for (let i = 0; i < 3; i++) await makeStencil(up.token);
  assert.equal((await guest('install-second-1')).account.freeLeft, 0);
  const back = (await (await postJson('/v1/auth/email/login', { email: 'second@example.com', password: 'hunter2hunter2', installId: 'install-second-1' })).json()) as { account: Record<string, any> };
  assert.equal(back.account.freeLeft, 0);
});

const json = async (res: Response | Promise<Response>) => (await res).json() as Promise<{ token: string; account: Record<string, any> }>;
const signUp = (email: string, installId?: string) => json(postJson('/v1/auth/email/signup', { email, password: 'hunter2hunter2', installId }));
const deleteMe = (token: string) => app.request('/v1/me', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });

test('signing in to an existing account and out leaves the phone’s own guest count alone', async () => {
  await signUp('main@example.com', 'install-other-phone');
  const phone = 'install-arun-1';
  assert.equal((await guest(phone)).account.freeLeft, 3);
  const login = () => json(postJson('/v1/auth/email/login', { email: 'main@example.com', password: 'hunter2hunter2', installId: phone }));
  await makeStencil((await login()).token);
  const g = await guest(phone);
  assert.equal(g.account.freeLeft, 3); // the account paid, not the guest
  // Not endless: once the guest has used them, signing in and out again brings none back.
  for (let i = 0; i < 3; i++) await makeStencil(g.token);
  await login();
  assert.equal((await guest(phone)).account.freeLeft, 0);
});

test('deleting an account or guest does not refill the free stencils', async () => {
  const phone = 'install-delete-1';
  const a = await signUp('gone@example.com', phone);
  for (let i = 0; i < 3; i++) await makeStencil(a.token);
  await deleteMe(a.token);
  // The phone remembers, however many times the guest is deleted too.
  for (let i = 0; i < 2; i++) {
    const g = await guest(phone);
    assert.equal(g.account.freeLeft, 0);
    await deleteMe(g.token);
  }
  // So does the email: signing up from a guest, or straight after deleting.
  await guest(phone);
  let again = await signUp('gone@example.com', phone);
  assert.equal(again.account.freeLeft, 0);
  await deleteMe(again.token);
  again = await signUp('GONE@example.com', phone);
  assert.equal(again.account.freeLeft, 0);
  // A different person on this phone still gets their own.
  assert.equal((await guest(phone)).account.freeLeft, 0);
  assert.equal((await signUp('new@example.com', phone)).account.freeLeft, 3);
  // Nothing readable is kept.
  assert.ok(!JSON.stringify(getDb().prepare('SELECT * FROM trial_people').all()).includes('gone'));
});

test('deleting an account with free stencils left keeps those for next time', async () => {
  const phone = 'install-delete-2';
  const a = await signUp('part@example.com', phone);
  await makeStencil(a.token);
  await deleteMe(a.token);
  await guest(phone);
  assert.equal((await signUp('part@example.com', phone)).account.freeLeft, 2);
});

test('Apple and Google accounts are remembered by their id and by their email', () => {
  const u = users.update(users.create({ google_sub: 'g-1' }).id, { identity_email: 'both@example.com', free_left: 0 });
  users.delete(u.id);
  assert.equal(trials.forNewAccount({ google_sub: 'g-1' }), 0);
  assert.equal(trials.forNewAccount({ apple_sub: 'a-1', identity_email: 'both@example.com' }), 0);
  assert.equal(trials.forNewAccount({ email: 'both@example.com' }), 0);
  assert.equal(trials.forNewAccount({ apple_sub: 'a-1' }), 3);
});

test('an account made before the phone had a guest counts as the phone’s trial', async () => {
  assert.equal((await signUp('direct@example.com', 'install-direct-1')).account.freeLeft, 3);
  assert.equal((await guest('install-direct-1')).account.freeLeft, 0);
});

test('phones from before the update are remembered', async () => {
  const g = await guest('install-before-1');
  getDb().exec('DELETE FROM trial_phones');
  migrate(getDb());
  await deleteMe(g.token);
  assert.equal((await guest('install-before-1')).account.freeLeft, 0);
});

test('a guest stencil that went to one account does not come off the next person’s free ones', async () => {
  const phone = 'install-handed-1';
  await signUp('first-owner@example.com', 'install-handed-other');
  const login = () => json(postJson('/v1/auth/email/login', { email: 'first-owner@example.com', password: 'hunter2hunter2', installId: phone }));
  await makeStencil((await guest(phone)).token);
  await login(); // takes the guest's stencil along
  // The guest itself still has only what it hadn't used.
  assert.equal((await guest(phone)).account.freeLeft, 2);
  // Someone else making their first account here starts with all of theirs.
  assert.equal((await signUp('someone-else@example.com', phone)).account.freeLeft, 3);
  assert.equal((await guest(phone)).account.freeLeft, 0);
});

test('a guest who used the free stencils does not get more by signing up', async () => {
  const g = await guest('install-used-1');
  for (let i = 0; i < 3; i++) await makeStencil(g.token);
  const up = (await (await postJson('/v1/auth/email/signup', { email: 'used@example.com', password: 'hunter2hunter2', installId: 'install-used-1' })).json()) as { account: Record<string, any> };
  assert.equal(up.account.freeLeft, 0);
});

test('upgrading the database gives back free stencils that accounts wrongly started without', async () => {
  const waiting = await signedOutPhone('install-old-1', 'old1@example.com');
  const missed = await signedOutPhone('install-old-2', 'old2@example.com');
  const spent = await guest('install-old-3');
  for (let i = 0; i < 3; i++) await makeStencil(spent.token);
  // Put the database back to how the old server left it.
  const db = getDb();
  db.prepare('UPDATE users SET email = ? WHERE id = ?').run('missed@example.com', missed.account.userId);
  db.prepare('UPDATE users SET email = ? WHERE id = ?').run('spent@example.com', spent.account.userId);
  db.exec('ALTER TABLE users DROP COLUMN trial_withheld');
  migrate(db);
  const row = (id: string) => db.prepare('SELECT free_left, trial_withheld FROM users WHERE id = ?').get(id) as { free_left: number; trial_withheld: number };
  assert.deepEqual({ ...row(missed.account.userId) }, { free_left: 3, trial_withheld: 0 });
  assert.deepEqual({ ...row(waiting.account.userId) }, { free_left: 0, trial_withheld: 1 });
  assert.deepEqual({ ...row(spent.account.userId) }, { free_left: 0, trial_withheld: 0 });
});

test('library backup: signed-in artists can save, list, download and delete stencils', async () => {
  const g = await guest('install-lib-guest');
  const auth = (t: string, extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${t}`, ...extra });
  assert.equal((await app.request('/v1/library', { headers: auth(g.token) })).status, 403);

  const up = (await (await postJson('/v1/auth/email/signup', { email: 'lib@example.com', password: 'hunter2hunter2' })).json()) as { token: string };
  const t = up.token;
  const json = (method: string, path: string, body: unknown) =>
    app.request(path, { method, headers: auth(t, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });

  assert.equal((await app.request('/v1/library/stencils/abcd1234/files/preview.png', { method: 'PUT', headers: auth(t), body: new Uint8Array([1]) })).status, 404);
  assert.equal((await json('PUT', '/v1/library/stencils/abcd1234', { meta: { name: 'Rose', files: { previewUri: 'preview.png' } } })).status, 200);
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const put = await app.request('/v1/library/stencils/abcd1234/files/preview.png', { method: 'PUT', headers: auth(t), body: png });
  assert.equal(put.status, 200);
  assert.equal((await app.request('/v1/library/stencils/abcd1234/files/..%2Fx.png', { method: 'PUT', headers: auth(t), body: png })).status, 400);
  assert.equal((await json('PUT', '/v1/library/collections', { list: [{ id: 'c1', name: 'Flash' }] })).status, 200);

  const list = (await (await app.request('/v1/library', { headers: auth(t) })).json()) as Record<string, any>;
  assert.equal(list.stencils.length, 1);
  assert.equal(list.stencils[0].meta.name, 'Rose');
  assert.deepEqual(list.stencils[0].files, ['preview.png']);
  assert.deepEqual(list.collections.list, [{ id: 'c1', name: 'Flash' }]);

  const file = await app.request('/v1/library/stencils/abcd1234/files/preview.png', { headers: auth(t) });
  assert.equal(file.headers.get('Content-Type'), 'image/png');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png);

  // Another artist can't see it.
  const other = (await (await postJson('/v1/auth/email/signup', { email: 'other@example.com', password: 'hunter2hunter2' })).json()) as { token: string };
  assert.equal((await app.request('/v1/library/stencils/abcd1234/files/preview.png', { headers: auth(other.token) })).status, 404);

  assert.equal((await app.request('/v1/library/stencils/abcd1234', { method: 'DELETE', headers: auth(t) })).status, 200);
  const after = (await (await app.request('/v1/library', { headers: auth(t) })).json()) as Record<string, any>;
  assert.equal(after.stencils[0].deleted, true);
  assert.equal((await app.request('/v1/library/stencils/abcd1234/files/preview.png', { headers: auth(t) })).status, 404);
});

test('stencil jobs: the same request id is made and charged once, and can be collected later', async () => {
  const { token } = await guest('install-jobs-1');
  const auth = { Authorization: `Bearer ${token}` };
  const first = await makeStencil(token, { requestId: 'req_abcdef123' });
  assert.equal(first.status, 200);
  assert.equal(first.body.account.freeLeft, 2);
  // The app lost the connection and sends it again: same stencil, no second charge or AI call.
  const calls = aiCalls;
  const again = await makeStencil(token, { requestId: 'req_abcdef123' });
  assert.equal(again.status, 200);
  assert.equal(again.body.id, first.body.id);
  assert.equal(aiCalls, calls);
  const me = await app.request('/v1/me', { headers: auth });
  assert.equal(((await me.json()) as any).account.freeLeft, 2);
  // Or it collects the finished job.
  const job = await app.request('/v1/stencils/jobs/req_abcdef123', { headers: auth });
  assert.equal(job.status, 200);
  assert.equal(((await job.json()) as any).id, first.body.id);
  const unknown = await app.request('/v1/stencils/jobs/req_unknown999', { headers: auth });
  assert.equal(unknown.status, 404);
  // Another account can't see it.
  const other = await guest('install-jobs-2');
  const theirs = await app.request('/v1/stencils/jobs/req_abcdef123', { headers: { Authorization: `Bearer ${other.token}` } });
  assert.equal(theirs.status, 404);
});

test('cancelling a stencil: nothing charged or saved, before, during or after the drawing', async () => {
  let release = () => {};
  let started = () => {};
  const drawing = new Promise<void>((r) => { started = r; });
  const slow = createApp({
    draw: async () => {
      started();
      await new Promise<void>((r) => { release = r; });
      return sampleDrawing();
    },
  });
  const { token } = await guest();
  const headers = { Authorization: `Bearer ${token}` };
  const send = async (target: typeof app, requestId: string) => {
    const form = new FormData();
    form.append('image', new File([new Uint8Array(await samplePhoto())], 'photo.jpg', { type: 'image/jpeg' }));
    form.append('requestId', requestId);
    return target.request('/v1/stencils', { method: 'POST', body: form, headers });
  };
  const cancel = async (target: typeof app, requestId: string) =>
    ((await (await target.request(`/v1/stencils/jobs/${requestId}`, { method: 'DELETE', headers })).json()) as any).cancelled;
  const freeLeft = async () => ((await (await app.request('/v1/me', { headers })).json()) as any).account.freeLeft;

  const running = send(slow, 'req_cancel_mid');
  await drawing;
  assert.equal(await cancel(slow, 'req_cancel_mid'), true);
  release();
  const res = await running;
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as any).code, 'cancelled');
  assert.equal(await freeLeft(), 3);

  assert.equal(await cancel(app, 'req_cancel_early'), true);
  assert.equal((await send(app, 'req_cancel_early')).status, 409);
  assert.equal(aiCalls, 0);

  assert.equal((await send(app, 'req_too_late')).status, 200);
  assert.equal(await freeLeft(), 2);
  // Finished, but it never reached the phone: given back once, however often Cancel is pressed.
  assert.deepEqual(await Promise.all([cancel(app, 'req_too_late'), cancel(app, 'req_too_late')]), [true, true]);
  assert.equal((await send(app, 'req_too_late')).status, 409);
  assert.equal(await freeLeft(), 3);

  // On a plan it goes back to the monthly allowance, and taking finished ones back is capped per day.
  await post('/v1/dev/grant', token, { plan: 'starter' });
  const creditsLeft = async () => ((await (await app.request('/v1/me', { headers })).json()) as any).account.creditsLeft;
  const full = await creditsLeft();
  for (let i = 0; i < 9; i++) {
    assert.equal((await send(app, `req_undo_${i}00`)).status, 200);
    assert.equal(await cancel(app, `req_undo_${i}00`), true);
  }
  assert.equal(await creditsLeft(), full);
  assert.equal((await send(app, 'req_over_cap')).status, 200);
  assert.equal(await cancel(app, 'req_over_cap'), false);
  assert.equal(await creditsLeft(), full - 1);
});

test('guest previews follow the artist into an account they already have', async () => {
  const signup = (await (await postJson('/v1/auth/email/signup', { email: 'old@artist.com', password: 'password1', installId: 'old-phone-1' })).json()) as any;
  const g = await guest('new-phone-1');
  const { body } = await makeStencil(g.token);
  const login = (await (await postJson('/v1/auth/email/login', { email: 'old@artist.com', password: 'password1', installId: 'new-phone-1' })).json()) as any;
  assert.equal(login.account.userId, signup.account.userId);
  await post('/v1/dev/grant', login.token, { plan: 'starter' });
  const unlocked = await post(`/v1/stencils/${body.id}/unlock`, login.token);
  assert.equal(unlocked.status, 200);
  assert.ok(((await unlocked.json()) as any).cleanPng);
  assert.equal((await post(`/v1/stencils/${body.id}/unlock`, g.token)).status, 404);
});

test('a dropped connection to the AI is tried again; if it stays down, a plain error and no charge', async (t) => {
  const live = createApp(); // the real Gemini client, on a stubbed network
  const { token } = await guest();
  const send = async () => {
    const form = new FormData();
    form.append('image', new File([new Uint8Array(await samplePhoto())], 'photo.jpg', { type: 'image/jpeg' }));
    return live.request('/v1/stencils', { method: 'POST', body: form, headers: { Authorization: `Bearer ${token}` } });
  };
  const drawing = (await sampleDrawing()).toString('base64');
  let calls = 0;
  let down = 1;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (down-- > 0) throw new TypeError('fetch failed');
    return Response.json({ candidates: [{ content: { parts: [{ inlineData: { data: drawing } }] } }] });
  });

  const ok = await send();
  assert.equal(ok.status, 200);
  assert.ok(calls >= 2);
  assert.equal(((await ok.json()) as any).account.freeLeft, 2);

  down = Infinity;
  const failed = await send();
  assert.equal(failed.status, 503);
  assert.equal(((await failed.json()) as any).code, 'ai_failed');
  const me = (await (await app.request('/v1/me', { headers: { Authorization: `Bearer ${token}` } })).json()) as any;
  assert.equal(me.account.freeLeft, 2);
});
