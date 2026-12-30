/**
 * Subscriptions and top-ups through RevenueCat.
 *
 * Without RevenueCat keys (before the store accounts exist) purchases are
 * simulated, so the whole flow can be tested: in demo mode locally, and with a
 * backend through its dev-only grant endpoint (DEV_PURCHASES=true on the server).
 */
import { Platform } from 'react-native';
import Purchases, { PRODUCT_CATEGORY, type PurchasesStoreProduct } from 'react-native-purchases';

import { api } from './api';
import { config, isDemoMode } from './config';
import { PLANS, planById, TOP_UP, type PlanId } from './plans';
import { useStore } from './store';
import type { Account } from './types';

const apiKey = Platform.select({ ios: config.revenueCat.iosKey, android: config.revenueCat.androidKey }) ?? '';
export const purchasesEnabled = apiKey !== '' && Platform.OS !== 'web';

let configured = false;
export function configurePurchases(appUserID: string) {
  if (!purchasesEnabled) return;
  if (!configured) {
    Purchases.configure({ apiKey, appUserID });
    configured = true;
  } else {
    void Purchases.logIn(appUserID);
  }
}

export class PurchaseCancelled extends Error {}

/**
 * Simulated purchases are for development builds only. TestFlight and store builds
 * (__DEV__ false) never grant a plan or top-up without a real store purchase.
 */
const simulate = __DEV__ && !purchasesEnabled;

function notLiveYet(): never {
  throw new Error('Payments are not live yet. Plans and top-ups will be available soon.');
}

const products = new Map<string, PurchasesStoreProduct>();

/** Localised prices from the store, falling back to the UK prices in plans.ts. */
export async function loadPrices(): Promise<Record<string, string>> {
  const fallback: Record<string, string> = Object.fromEntries([
    ...PLANS.map((p) => [p.productId, p.price]),
    [TOP_UP.productId, TOP_UP.price],
  ]);
  if (!purchasesEnabled) return fallback;
  try {
    const subs = await Purchases.getProducts(PLANS.map((p) => p.productId), PRODUCT_CATEGORY.SUBSCRIPTION);
    const packs = await Purchases.getProducts([TOP_UP.productId], PRODUCT_CATEGORY.NON_SUBSCRIPTION);
    for (const p of [...subs, ...packs]) {
      // Android subscription ids come back as "id:base-plan".
      const id = p.identifier.split(':')[0];
      products.set(id, p);
      fallback[id] = p.priceString;
    }
  } catch {
    // keep fallback prices
  }
  return fallback;
}

async function buy(productId: string) {
  let product = products.get(productId);
  if (!product) {
    await loadPrices();
    product = products.get(productId);
  }
  if (!product) throw new Error('This plan is not available in the store yet.');
  try {
    await Purchases.purchaseStoreProduct(product);
  } catch (e) {
    if ((e as { userCancelled?: boolean }).userCancelled) throw new PurchaseCancelled();
    throw e;
  }
}

function simulateLocally(patch: (a: Account) => Partial<Account>) {
  const { account, updateAccount } = useStore.getState();
  updateAccount(patch(account));
}

const nextMonth = () => {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString();
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * After a real purchase the server learns about it from RevenueCat (sync, or the
 * webhook a few seconds later). Keep asking until the plan or credits change,
 * so the user sees what they paid for without reopening the app.
 */
async function refreshFromServer(devFallback: () => Promise<{ account: Partial<Account> }>, changed: (a: Partial<Account>) => boolean) {
  if (!purchasesEnabled) {
    useStore.getState().updateAccount((await devFallback()).account);
    return;
  }
  for (let i = 0; i < 6; i++) {
    const res = await api.syncPurchases();
    useStore.getState().refreshAccount(res.account);
    if (changed(res.account)) return;
    await sleep(2000);
  }
}

/** Moving to a smaller plan: the store keeps the current one until the paid month ends. */
export const isDowngrade = (from: PlanId | null, to: PlanId) =>
  from !== null && PLANS.findIndex((p) => p.id === to) < PLANS.findIndex((p) => p.id === from);

export async function subscribe(planId: PlanId) {
  const plan = planById(planId)!;
  const later = isDowngrade(useStore.getState().account.plan, planId);
  if (!purchasesEnabled && !simulate) notLiveYet();
  if (isDemoMode && simulate) {
    const pool = plan.monthlyStencils * plan.artists; // Studio: 2 artists × 120 share one pool for now
    simulateLocally(() => ({
      plan: planId,
      creditsLeft: pool,
      creditsTotal: pool,
      resetsAt: nextMonth(),
      renewsAt: nextMonth(),
    }));
    return;
  }
  if (purchasesEnabled) await buy(plan.productId);
  if (purchasesEnabled && later) return; // nothing changes on the server until the next renewal
  await refreshFromServer(() => devGrant({ plan: planId }), (a) => a.plan === planId);
}

export async function buyTopUp() {
  if (!purchasesEnabled && !simulate) notLiveYet();
  if (isDemoMode && simulate) {
    simulateLocally((a) => ({ creditsLeft: a.creditsLeft + TOP_UP.stencils, creditsTotal: a.creditsTotal + TOP_UP.stencils }));
    return;
  }
  const before = useStore.getState().account.creditsLeft;
  if (purchasesEnabled) await buy(TOP_UP.productId);
  await refreshFromServer(() => devGrant({ topUp: true }), (a) => (a.creditsLeft ?? 0) > before);
}

export async function restore() {
  if (purchasesEnabled) await Purchases.restorePurchases();
  if (!isDemoMode) {
    const res = await api.syncPurchases();
    useStore.getState().refreshAccount(res.account);
  }
}

export async function manageSubscription() {
  if (purchasesEnabled) await Purchases.showManageSubscriptions();
}

/** Server endpoint that only exists when the backend runs with DEV_PURCHASES=true. */
async function devGrant(body: { plan?: PlanId; topUp?: boolean }) {
  const res = await fetch(`${config.apiUrl}/v1/dev/grant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${useStore.getState().account.token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('Purchases are not set up yet.');
  return (await res.json()) as { account: Partial<Account> };
}
