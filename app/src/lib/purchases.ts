/**
 * Subscriptions and top-ups through RevenueCat.
 *
 * Without RevenueCat keys (before the store accounts exist) purchases are
 * simulated, so the whole flow can be tested: in demo mode locally, and with a
 * backend through its dev-only grant endpoint (DEV_PURCHASES=true on the server).
 */
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import Purchases, { PRODUCT_CATEGORY, type PurchasesStoreProduct } from 'react-native-purchases';

import { api } from './api';
import { config, isDemoMode } from './config';
import { OFFLINE_MESSAGE } from './errors';
import { PLANS, planById, TOP_UP, type PlanId } from './plans';
import { activePlans, afterFailedBuy, isMissingPlan, pickPrices, type BuyError } from './purchaseRules';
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
    // Tried again before buying or restoring if this fails (see ensureRightAccount).
    void Purchases.logIn(appUserID).catch(() => undefined);
  }
}

/**
 * The store helper must be on the Tracery account that's signed in before any money moves. Switching account
 * needs a connection, and if that failed a purchase would go to whoever was signed in before.
 */
async function ensureRightAccount() {
  const { userId } = useStore.getState().account;
  if (!userId) throw new Error(OFFLINE_MESSAGE);
  if (!configured) return configurePurchases(userId);
  try {
    if ((await Purchases.getAppUserID()) !== userId) await Purchases.logIn(userId);
  } catch {
    throw new Error(`${OFFLINE_MESSAGE} Nothing was charged.`);
  }
}

export class PurchaseCancelled extends Error {}

/** Paid for, but Tracery couldn't be reached (or hasn't heard from the store yet). Sorts itself out later. */
export class PurchasePending extends Error {
  constructor(paid = true) {
    super(
      paid
        ? 'You’ve paid, but we couldn’t switch it on yet. Check your connection and open Tracery again, or tap Restore purchases. You won’t be charged twice.'
        : 'The connection dropped before we could finish. If you were charged, open Tracery again once you’re online, or tap Restore purchases, and it will appear.',
    );
  }
}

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
  const ukPrices: Record<string, string> = Object.fromEntries([
    ...PLANS.map((p) => [p.productId, p.price]),
    [TOP_UP.productId, TOP_UP.price],
  ]);
  if (!purchasesEnabled) return ukPrices;
  try {
    const subs = await Purchases.getProducts(PLANS.map((p) => p.productId), PRODUCT_CATEGORY.SUBSCRIPTION);
    const packs = await Purchases.getProducts([TOP_UP.productId], PRODUCT_CATEGORY.NON_SUBSCRIPTION);
    for (const p of [...subs, ...packs]) {
      // Android subscription ids come back as "id:base-plan".
      products.set(p.identifier.split(':')[0], p);
    }
    const store = await Purchases.getStorefront().catch(() => null);
    return pickPrices(PLANS, ukPrices, [...subs, ...packs], store?.countryCode ?? null);
  } catch {
    return ukPrices;
  }
}

/** The store's price for each product, once it has answered; the UK price until then. */
export function usePrices() {
  const [prices, setPrices] = useState<Record<string, string>>({});
  useEffect(() => {
    void loadPrices().then(setPrices);
  }, []);
  return (p: { productId: string; price: string }) => prices[p.productId] ?? p.price;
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
    const plan = PLANS.find((p) => p.productId === productId);
    const active = plan ? activePlans(PLANS, await activeSubscriptions()).includes(plan.id) : false;
    const next = afterFailedBuy(e as BuyError, active, unconfirmed);
    if (next === 'cancelled') throw new PurchaseCancelled();
    if (next === 'failed') throw e;
    if (next === 'unsure') {
      unconfirmed = true;
      throw new PurchasePending(false);
    }
    // Already paid for: bring it to this account instead of failing.
    if (next === 'restore') await Purchases.restorePurchases();
  }
}

/** What the store helper says this account is paying for right now. Empty if it can't be asked. */
async function activeSubscriptions(): Promise<string[]> {
  try {
    await Purchases.invalidateCustomerInfoCache();
    return (await Purchases.getCustomerInfo()).activeSubscriptions;
  } catch {
    return [];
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
 * so the user sees what they paid for without reopening the app. A dropped connection is not a failed
 * purchase: it is tried again here, and then whenever the app is opened (watchPurchases).
 */
async function refreshFromServer(devFallback: () => Promise<{ account: Partial<Account> }>, changed: (a: Partial<Account>) => boolean) {
  if (!purchasesEnabled) {
    useStore.getState().updateAccount((await devFallback()).account);
    return;
  }
  const giveUpAt = Date.now() + 40_000;
  for (let i = 0; i < 6 && Date.now() < giveUpAt; i++) {
    if (i) await sleep(2000);
    const account = await checkWithServer();
    if (account && changed(account)) return;
  }
  unconfirmed = true;
  throw new PurchasePending();
}

/** Asks the server to look up what's paid for. Null if it couldn't be asked. */
async function checkWithServer(): Promise<Partial<Account> | null> {
  try {
    const { account } = await api.syncPurchases();
    useStore.getState().refreshAccount(account);
    return account;
  } catch {
    return null;
  }
}

/** Something was paid for that Tracery hasn't shown yet. */
let unconfirmed = false;
let checking = false;

async function catchUp(active?: string[]) {
  if (checking || isDemoMode || !useStore.getState().account.token) return;
  checking = true;
  try {
    await ensureRightAccount();
    const { userId, plan, renewsAt } = useStore.getState().account;
    const ranOut = plan !== null && renewsAt !== null && Date.parse(renewsAt) < Date.now();
    const subs = active ?? (await Purchases.getCustomerInfo()).activeSubscriptions;
    if (userId !== useStore.getState().account.userId) return;
    if (!unconfirmed && !ranOut && !isMissingPlan(PLANS, plan, subs)) return;
    if (await checkWithServer()) unconfirmed = false;
  } catch {
    // Offline: tried again next time the app is opened.
  } finally {
    checking = false;
  }
}

/**
 * Picks up a purchase that never reached the screen: the connection dropped, or the app was closed half-way.
 * Runs at launch, on coming back to the app, and when the store helper hears about a purchase.
 */
export function watchPurchases() {
  if (!purchasesEnabled) return;
  void catchUp();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void catchUp();
  });
  Purchases.addCustomerInfoUpdateListener((info) => {
    void Purchases.getAppUserID().then((id) => {
      if (id === useStore.getState().account.userId) return catchUp(info.activeSubscriptions);
    }).catch(() => undefined);
  });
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
  if (purchasesEnabled) {
    await ensureRightAccount();
    await buy(plan.productId);
  }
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
  if (purchasesEnabled) {
    await ensureRightAccount();
    await buy(TOP_UP.productId);
  }
  await refreshFromServer(() => devGrant({ topUp: true }), (a) => (a.creditsLeft ?? 0) > before);
}

export async function restore() {
  if (!purchasesEnabled) {
    if (!isDemoMode) useStore.getState().refreshAccount((await api.syncPurchases()).account);
    return;
  }
  await ensureRightAccount();
  const { activeSubscriptions: active } = await Purchases.restorePurchases();
  if (isDemoMode) return;
  if (activePlans(PLANS, active).length) await refreshFromServer(noDevFallback, (a) => !isMissingPlan(PLANS, a.plan ?? null, active));
  // Nothing running at the store: one check, which has to work before we may say there is nothing.
  else useStore.getState().refreshAccount((await api.syncPurchases()).account);
}

export async function manageSubscription() {
  if (purchasesEnabled) await Purchases.showManageSubscriptions();
}

const noDevFallback = () => Promise.reject(new Error('Purchases are not set up yet.'));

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
