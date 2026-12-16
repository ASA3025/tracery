import { users, type User } from './db.js';
import { PLANS, type PlanId } from './plans.js';

export const isSubscribed = (u: User) => u.plan !== null;

/** Can this stencil use the AI engine? (Paid credits, or a free trial stencil.) */
export const canUseAi = (u: User) => (isSubscribed(u) ? u.credits_left > 0 : u.free_left > 0);

/** Charge one AI stencil. Called only after the AI succeeded. */
export function chargeAi(u: User): User {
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
export const publicAccount = (u: User) => ({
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
