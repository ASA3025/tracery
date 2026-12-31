/** Decisions about store purchases. No React Native imports, so they can be tested in Node. */
import type { Plan, PlanId } from './plans';

type PlanIds = Pick<Plan, 'id' | 'productId'>[];

/** The store's answer when it isn't a new purchase but may already be paid for. Names from RevenueCat's error codes. */
export type BuyError = { userCancelled?: boolean | null; code?: string };
const ALREADY_PAID = ['6', '7']; // PRODUCT_ALREADY_PURCHASED_ERROR, RECEIPT_ALREADY_IN_USE_ERROR
const NO_ANSWER = ['10', '11', '16', '35']; // network, unexpected backend answer, unknown backend, offline

/**
 * What to do when buying didn't go straight through. Apple's "You are currently subscribed" box can come back as
 * "already purchased" or as a plain cancel, so a cancel is only a cancel if this account has nothing paid for
 * and no earlier purchase is waiting. A lost connection may come after Apple took the payment, so it is `unsure`.
 */
export function afterFailedBuy(e: BuyError, activeForThisAccount: boolean, waiting: boolean): 'confirm' | 'restore' | 'cancelled' | 'unsure' | 'failed' {
  if (e.code !== undefined && ALREADY_PAID.includes(String(e.code))) return 'restore';
  if (activeForThisAccount) return 'confirm';
  if (e.userCancelled) return waiting ? 'restore' : 'cancelled';
  return NO_ANSWER.includes(String(e.code)) ? 'unsure' : 'failed';
}

/** Plans the store says are running. Android ids come back as "id:base-plan". */
export const activePlans = (plans: PlanIds, activeSubscriptions: string[]): PlanId[] =>
  plans.filter((p) => activeSubscriptions.some((s) => s.split(':')[0] === p.productId)).map((p) => p.id);

/** The store says a plan is running that Tracery isn't showing, so Tracery should check again. */
export const isMissingPlan = (plans: PlanIds, shown: PlanId | null, activeSubscriptions: string[]) => {
  const active = activePlans(plans, activeSubscriptions);
  return active.length > 0 && (shown === null || !active.includes(shown));
};

type StorePrice = { identifier: string; priceString: string; currencyCode: string };

/**
 * Prices to show. Apple sometimes sends a UK customer a product priced in dollars (a known fault in TestFlight),
 * while charging the right pounds. When the store account is British, or the plans came back in pounds, anything
 * in another currency is wrong and our own UK price is shown instead.
 */
export function pickPrices(plans: PlanIds, ukPrices: Record<string, string>, products: StorePrice[], storeCountry: string | null): Record<string, string> {
  const planIds = plans.map((p) => p.productId);
  const id = (p: StorePrice) => p.identifier.split(':')[0];
  const british = storeCountry === 'GBR' || storeCountry === 'GB' || products.some((p) => planIds.includes(id(p)) && p.currencyCode === 'GBP');
  const out = { ...ukPrices };
  for (const p of products) if (!british || p.currencyCode === 'GBP') out[id(p)] = p.priceString;
  return out;
}
