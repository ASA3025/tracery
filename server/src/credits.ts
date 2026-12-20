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

/** Can this stencil use the AI engine? (Paid credits, or a free trial stencil.) */
export const canUseAi = (u: User) => isTester(u) || (u.plan !== null ? u.credits_left > 0 : u.free_left > 0);

/** Charge one AI stencil. Called only after the AI succeeded. */
export function chargeAi(u: User): User {
  if (isTester(u)) return u;
  if (isSubscribed(u)) return users.update(u.id, { credits_left: Math.max(0, u.credits_left - 1) });
  return users.update(u.id, { free_left: Math.max(0, u.free_left - 1) });
}

/** New subscription or a renewal: monthly allowance resets (no rollover). */
export function startPeriod(u: User, plan: PlanId, periodEnd: string | null): User {
  const n = PLANS[plan].monthlyStencils;
  return users.update(u.id, { plan, credits_left: n, credits_total: n, period_end: periodEnd });
}

/** Plan change mid-period: keep what was used, move to the new allowance. */
export function changePlan(u: User, plan: PlanId, periodEnd: string | null): User {
  const used = Math.max(0, u.credits_total - u.credits_left);
  const n = PLANS[plan].monthlyStencils;
  return users.update(u.id, { plan, credits_total: n, credits_left: Math.max(0, n - used), period_end: periodEnd });
}

export function addTopUp(u: User, n: number): User {
  return users.update(u.id, { credits_left: u.credits_left + n, credits_total: u.credits_total + n });
}

export function endSubscription(u: User): User {
  return users.update(u.id, { plan: null, credits_left: 0, credits_total: 0, period_end: null });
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
  email: u.email ?? null,
  studio: u.studio,
  plan: u.plan,
  creditsLeft: u.credits_left,
  creditsTotal: u.credits_total,
  freeLeft: u.free_left,
  resetsAt: u.period_end,
  renewsAt: u.period_end,
});
