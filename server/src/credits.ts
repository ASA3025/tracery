import { config } from './config.js';
import { users, type User } from './db.js';
import { PLANS, type PlanId } from './plans.js';

/** Owner/tester account (TESTER_EMAILS / TESTER_USER_IDS): unlimited clean AI stencils, never charged. */
export const isTester = (u: User) =>
  config.testerUserIds.has(u.id) ||
  (!!u.email && config.testerEmails.has(u.email)) ||
  (!!u.identity_email && config.testerEmails.has(u.identity_email));

/** What testers see in the app: an unlocked plan with a full meter. */
const TESTER_PLAN: PlanId = 'studio';
const TESTER_CREDITS = 9999;

/** Paid plan, or a tester (gets clean files like a subscriber). */
export const isSubscribed = (u: User) => u.plan !== null || isTester(u);

/** Can this stencil use the AI engine? (Monthly allowance, a bought top-up, or a free trial stencil.) */
export const canUseAi = (u: User) => isTester(u) || u.topup_left > 0 || (u.plan !== null ? u.credits_left > 0 : u.free_left > 0);

/**
 * Charge one AI stencil. Called only after the AI succeeded. The monthly allowance goes first and
 * bought top-ups last, so nothing paid for is used up early. Without a plan, leftover top-ups go
 * before the free trial, because they give a clean file (`paid`) and the trial a watermarked one.
 */
export function chargeAi(u: User): { user: User; paid: boolean; from: ChargedFrom } {
  if (isTester(u)) return { user: u, paid: true, from: null };
  if (u.plan !== null && u.credits_left > 0) return { user: users.update(u.id, { credits_left: u.credits_left - 1 }), paid: true, from: 'credits' };
  if (u.topup_left > 0) return { user: users.update(u.id, { topup_left: u.topup_left - 1 }), paid: true, from: 'topup' };
  return { user: users.update(u.id, { free_left: Math.max(0, u.free_left - 1) }), paid: u.plan !== null, from: u.free_left > 0 ? 'free' : null };
}

/** Which allowance a stencil came out of (`null`: nothing was taken). */
export type ChargedFrom = 'credits' | 'topup' | 'free' | null;

/** Gives one AI stencil back to where it came from. Never goes above a plan's monthly allowance. */
export function refundAi(u: User, from: ChargedFrom): User {
  if (from === 'credits') return users.update(u.id, { credits_left: Math.min(u.credits_total, u.credits_left + 1) });
  if (from === 'topup') return users.update(u.id, { topup_left: u.topup_left + 1 });
  if (from === 'free') return users.update(u.id, { free_left: u.free_left + 1 });
  return u;
}

/** Has this paid month not been handled yet? Each one starts when the store bills it, later than the last. */
export const isNewPeriod = (u: User, start: number | null) => u.period_start === null || start === null || start > u.period_start;

/** New subscription or a renewal: monthly allowance resets (no rollover). Top-ups are untouched. */
export function startPeriod(u: User, plan: PlanId, periodEnd: string | null, periodStart: number | null = null): User {
  const n = PLANS[plan].monthlyStencils;
  return users.update(u.id, { plan, credits_left: n, credits_total: n, period_end: periodEnd, period_start: periodStart ?? u.period_start });
}

/** Plan change mid-period: keep what was used, move to the new allowance. */
export function changePlan(u: User, plan: PlanId, periodEnd: string | null): User {
  const used = Math.max(0, u.credits_total - u.credits_left);
  const n = PLANS[plan].monthlyStencils;
  return users.update(u.id, { plan, credits_total: n, credits_left: Math.max(0, n - used), period_end: periodEnd });
}

/** Bought credits don't expire (App Store guideline 3.1.1): they outlive renewals and the plan itself. */
export function addTopUp(u: User, n: number): User {
  return users.update(u.id, { topup_left: u.topup_left + n });
}

/** `periodStart`: the month that ended, so a late message about it can't start it again. */
export function endSubscription(u: User, periodStart: number | null = null): User {
  return users.update(u.id, { plan: null, credits_left: 0, credits_total: 0, period_end: null, period_start: periodStart ?? u.period_start });
}

/** Shape the app expects (src/lib/types.ts Account). */
export const publicAccount = (u: User) => (isTester(u) ? testerAccount(u) : realAccount(u));

const testerAccount = (u: User) => ({
  ...realAccount(u),
  plan: u.plan ?? TESTER_PLAN,
  creditsLeft: TESTER_CREDITS,
  creditsTotal: TESTER_CREDITS,
  freeLeft: TESTER_CREDITS,
});

const realAccount = (u: User) => ({
  userId: u.id,
  artistName: u.artist_name,
  /** The address they sign in with: their own, or the one Apple/Google gave us. */
  email: u.email ?? u.identity_email ?? null,
  /** False for guests, and for Apple/Google accounts that never set one. */
  hasPassword: u.password_hash !== null,
  studio: u.studio,
  plan: u.plan,
  creditsLeft: u.plan ? u.credits_left + u.topup_left : 0,
  creditsTotal: u.plan ? u.credits_total + u.topup_left : 0,
  // Without a plan the app shows this number, so leftover top-ups are counted here.
  freeLeft: u.plan ? u.free_left : u.free_left + u.topup_left,
  resetsAt: u.period_end,
  renewsAt: u.period_end,
});
