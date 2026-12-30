/**
 * RevenueCat → credits. The app uses our user id as the RevenueCat app_user_id.
 * Webhook events keep credits right; /v1/purchases/sync re-reads the subscriber
 * straight after a purchase so the app doesn't wait for the webhook.
 */
import { config } from './config.js';
import { addTopUp, changePlan, endSubscription, isNewPeriod, startPeriod } from './credits.js';
import { markEventOnce, markTopUpOnce, users, type User } from './db.js';
import { planForProduct, TOP_UP } from './plans.js';

type RcEvent = {
  id: string;
  type: string;
  app_user_id: string;
  original_app_user_id?: string;
  aliases?: string[];
  product_id?: string;
  /** When the store billed this period. */
  purchased_at_ms?: number | null;
  expiration_at_ms?: number | null;
  transaction_id?: string;
};

const iso = (ms?: number | null) => (ms ? new Date(ms).toISOString() : null);

function findUser(e: RcEvent): User | undefined {
  for (const id of [e.app_user_id, e.original_app_user_id, ...(e.aliases ?? [])]) {
    if (id && !id.startsWith('$RCAnonymousID')) {
      const u = users.get(id);
      if (u) return u;
    }
  }
  return undefined;
}

export function handleRevenueCatEvent(e: RcEvent): 'ok' | 'duplicate' | 'ignored' {
  if (!markEventOnce(e.id)) return 'duplicate';
  const user = findUser(e);
  if (!user) return 'ignored';
  const plan = e.product_id ? planForProduct(e.product_id) : null;
  const start = e.purchased_at_ms ?? null;
  // Messages can arrive late or out of order. One about an earlier month must not touch the current one.
  const outdated = start !== null && user.period_start !== null && start < user.period_start;
  switch (e.type) {
    case 'INITIAL_PURCHASE':
    case 'RENEWAL':
      // One refill per paid month, however many messages mention it.
      if (!isNewPeriod(user, start)) return 'duplicate';
      if (plan) startPeriod(user, plan, iso(e.expiration_at_ms), start);
      return 'ok';
    case 'UNCANCELLATION':
    case 'SUBSCRIPTION_EXTENDED':
      // Same period, still running: no new allowance (or cancelling and un-cancelling would refill it).
      if (outdated) return 'ignored';
      if (plan && !user.plan && isNewPeriod(user, start)) startPeriod(user, plan, iso(e.expiration_at_ms), start);
      else if (user.plan && e.expiration_at_ms) users.update(user.id, { period_end: iso(e.expiration_at_ms) });
      return 'ok';
    case 'NON_RENEWING_PURCHASE':
      if (e.product_id?.split(':')[0] === TOP_UP.productId && markTopUpOnce(e.transaction_id ?? e.id, user.id)) {
        addTopUp(user, TOP_UP.stencils);
      }
      return 'ok';
    case 'EXPIRATION':
      if (outdated) return 'ignored';
      endSubscription(user, start);
      return 'ok';
    default:
      // CANCELLATION (still active until expiry), BILLING_ISSUE, TEST, TRANSFER…: nothing to change yet.
      // PRODUCT_CHANGE only announces a change: an upgrade comes with its own RENEWAL straight away, and a
      // downgrade keeps the plan already paid for until the RENEWAL at the end of the month.
      return 'ignored';
  }
}

/** Reads the subscriber from RevenueCat and makes sure the plan in our DB matches. */
export async function syncFromRevenueCat(user: User): Promise<User> {
  if (!config.revenueCat.secretKey) return user;
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(user.id)}`, {
    headers: { Authorization: `Bearer ${config.revenueCat.secretKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`RevenueCat ${res.status}`);
  const body = (await res.json()) as {
    subscriber?: {
      subscriptions?: Record<string, RcSubscription>;
      non_subscriptions?: Record<string, { id: string; store_transaction_id?: string }[]>;
    };
  };
  const subs = body.subscriber?.subscriptions ?? {};
  user = applyPlan(user, subs);
  for (const [productId, purchases] of Object.entries(body.subscriber?.non_subscriptions ?? {})) {
    if (productId.split(':')[0] !== TOP_UP.productId) continue;
    for (const p of purchases) {
      if (markTopUpOnce(p.store_transaction_id ?? p.id, user.id)) user = addTopUp(users.get(user.id)!, TOP_UP.stencils);
    }
  }
  return user;
}

type RcSubscription = { expires_date: string | null; purchase_date?: string | null };

function applyPlan(user: User, subs: Record<string, RcSubscription>): User {
  let best: { plan: ReturnType<typeof planForProduct>; expires: string | null; start: number | null } | null = null;
  for (const [productId, s] of Object.entries(subs)) {
    const plan = planForProduct(productId);
    if (!plan || (s.expires_date && new Date(s.expires_date) < new Date())) continue;
    if (!best || (s.expires_date ?? '') > (best.expires ?? '')) best = { plan, expires: s.expires_date, start: s.purchase_date ? Date.parse(s.purchase_date) : null };
  }
  if (!best?.plan) return user.plan ? endSubscription(user) : user;
  if (user.plan === best.plan) return user;
  // First time we see this plan (webhook not here yet): start the period now.
  if (user.plan) return changePlan(user, best.plan, best.expires);
  return isNewPeriod(user, best.start) ? startPeriod(user, best.plan, best.expires, best.start) : user;
}
