/**
 * RevenueCat → credits. The app uses our user id as the RevenueCat app_user_id.
 * Webhook events keep credits right. /v1/purchases/sync asks RevenueCat directly, straight after a purchase,
 * on Buy again and on Restore purchases, so a plan that was paid for never depends on one message arriving.
 */
import { config } from './config.js';
import { addTopUp, endSubscription, holdPeriod, isNewPeriod, startPeriod, type PaidMonth } from './credits.js';
import { forgetEvent, markEventOnce, markTopUpOnce, paidMonths, users, type User } from './db.js';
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
  original_transaction_id?: string;
  /** TRANSFER only: the accounts a subscription moved between. */
  transferred_from?: string[];
  transferred_to?: string[];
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

/** Throws when RevenueCat couldn't be asked, so the webhook answers with an error and RevenueCat sends it again. */
export async function handleRevenueCatEvent(e: RcEvent): Promise<'ok' | 'duplicate' | 'ignored'> {
  if (!markEventOnce(e.id)) return 'duplicate';
  if (e.type !== 'TRANSFER') return handleUserEvent(e);
  try {
    return await handleTransfer(e);
  } catch (err) {
    forgetEvent(e.id);
    throw err;
  }
}

/**
 * The same Apple or Google account bought or restored on another Tracery account, so the subscription moved. The
 * message doesn't say which plan, so both sides are looked up. The receiver first: it takes over what is left.
 */
async function handleTransfer(e: RcEvent): Promise<'ok' | 'ignored'> {
  if (!config.revenueCat.readKey) return 'ignored';
  const ids = [...(e.transferred_to ?? []), ...(e.transferred_from ?? [])].filter((id) => users.get(id));
  for (const id of ids) await syncFromRevenueCat(users.get(id)!);
  return ids.length ? 'ok' : 'ignored';
}

function handleUserEvent(e: RcEvent): 'ok' | 'duplicate' | 'ignored' {
  const user = findUser(e);
  if (!user) return 'ignored';
  const result = applyEvent(user, e);
  onePlanPerSubscription(user.id, e);
  return result;
}

/**
 * Someone with Pro on one account who upgrades while signed in to another has one subscription, so only the account
 * with its newest month keeps a plan. Normally a TRANSFER message says so too; this doesn't rely on it.
 */
function onePlanPerSubscription(userId: string, e: RcEvent) {
  const user = users.get(userId);
  if (!user?.plan || !e.transaction_id || !e.original_transaction_id || user.period_tx !== e.transaction_id) return;
  paidMonths.setSubscription(e.transaction_id, e.original_transaction_id);
  for (const other of paidMonths.othersOn(e.original_transaction_id, user.id)) {
    if ((other.period_start ?? 0) <= (user.period_start ?? 0)) endSubscription(other);
  }
}

function applyEvent(user: User, e: RcEvent): 'ok' | 'duplicate' | 'ignored' {
  const plan = e.product_id ? planForProduct(e.product_id) : null;
  const start = e.purchased_at_ms ?? null;
  const tx = e.transaction_id ?? null;
  const month = plan && { plan, end: iso(e.expiration_at_ms), start, tx };
  // Messages can arrive late or out of order. One about an earlier month must not touch the current one, nor one
  // about a month that has since moved to another account.
  const holder = tx && plan ? paidMonths.get(tx)?.user_id : undefined;
  const outdated = (start !== null && user.period_start !== null && Math.floor(start / 1000) < Math.floor(user.period_start / 1000)) || (holder !== undefined && holder !== user.id);
  switch (e.type) {
    case 'INITIAL_PURCHASE':
    case 'RENEWAL':
      // One refill per paid month, however many messages mention it.
      if (holder !== undefined || !isNewPeriod(user, start)) return 'duplicate';
      if (month) startPeriod(user, month);
      return 'ok';
    case 'UNCANCELLATION':
    case 'SUBSCRIPTION_EXTENDED':
      // Same period, still running: no new allowance (or cancelling and un-cancelling would refill it).
      if (outdated) return 'ignored';
      if (month && !user.plan && isNewPeriod(user, start)) startPeriod(user, month);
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
      // CANCELLATION (still active until expiry), BILLING_ISSUE, TEST…: nothing to change yet.
      // PRODUCT_CHANGE only announces a change: an upgrade comes with its own RENEWAL straight away, and a
      // downgrade keeps the plan already paid for until the RENEWAL at the end of the month.
      return 'ignored';
  }
}

type RcSubscription = {
  expires_date: string | null;
  grace_period_expires_date?: string | null;
  purchase_date?: string | null;
  store_transaction_id?: string | number | null;
};

/** Asks RevenueCat what this account has paid for, and makes our records match. */
export async function syncFromRevenueCat(user: User, timeoutMs = 10_000): Promise<User> {
  if (!config.revenueCat.readKey) return user;
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(user.id)}`, {
    headers: { Authorization: `Bearer ${config.revenueCat.readKey}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`RevenueCat ${res.status}`);
  const body = (await res.json()) as {
    subscriber?: {
      subscriptions?: Record<string, RcSubscription>;
      non_subscriptions?: Record<string, { store_transaction_id?: string | number | null }[]>;
    };
  };
  if (!body.subscriber) throw new Error('RevenueCat sent no subscriber');
  // Read again: a store message may have changed the account while we waited.
  const now = users.get(user.id);
  if (!now) return user;
  user = applyPlan(now, body.subscriber.subscriptions ?? {});
  for (const [productId, purchases] of Object.entries(body.subscriber.non_subscriptions ?? {})) {
    if (productId.split(':')[0] !== TOP_UP.productId) continue;
    for (const p of purchases) {
      // Without the store's own id it can't be matched to the store message, and would be added twice.
      if (p.store_transaction_id && markTopUpOnce(String(p.store_transaction_id), user.id)) user = addTopUp(user, TOP_UP.stencils);
    }
  }
  return user;
}

/**
 * The paid month has run out but no store message said renewed or ended: ask. Covers a lost message, and a plan
 * that moved to another account. If RevenueCat can't be reached the plan stays as it is.
 */
export async function checkOverdue(user: User): Promise<User> {
  if (!user.plan || !user.period_end || Date.parse(user.period_end) > Date.now() - 10 * 60_000) return user;
  try {
    return await syncFromRevenueCat(user, 4_000);
  } catch {
    return user;
  }
}

function applyPlan(user: User, subs: Record<string, RcSubscription>): User {
  let best: (PaidMonth & { start: number | null }) | null = null;
  for (const [productId, s] of Object.entries(subs)) {
    const plan = planForProduct(productId);
    const end = [s.expires_date, s.grace_period_expires_date].filter((d): d is string => !!d).sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
    if (!plan || (end && Date.parse(end) < Date.now())) continue;
    const start = s.purchase_date ? Date.parse(s.purchase_date) : null;
    // After an upgrade both can be listed: the one bought last counts.
    if (!best || (start ?? 0) > (best.start ?? 0)) best = { plan, end, start, tx: s.store_transaction_id ? String(s.store_transaction_id) : null };
  }
  if (best) return holdPeriod(user, best);
  return user.plan ? endSubscription(user) : user;
}
