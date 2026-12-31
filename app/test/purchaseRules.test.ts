import { test } from 'node:test';
import assert from 'node:assert/strict';

import { activePlans, afterFailedBuy, isMissingPlan, pickPrices } from '../src/lib/purchaseRules.ts';
import { PLANS, TOP_UP } from '../src/lib/plans.ts';

const PRO = 'tracery_pro_monthly';
const uk = Object.fromEntries([...PLANS, TOP_UP].map((p) => [p.productId, p.price]));

test('Buy again when the store says it is already paid for brings the plan back', () => {
  assert.equal(afterFailedBuy({ code: '6' }, false, false), 'restore');
  assert.equal(afterFailedBuy({ code: '7' }, false, false), 'restore');
  assert.equal(afterFailedBuy({ code: '1', userCancelled: true }, true, false), 'confirm');
  assert.equal(afterFailedBuy({ code: '1', userCancelled: true }, false, true), 'restore', 'an earlier purchase is waiting');
});

test('a plain cancel stays a cancel, and a lost connection is not called a failure', () => {
  assert.equal(afterFailedBuy({ code: '1', userCancelled: true }, false, false), 'cancelled');
  assert.equal(afterFailedBuy({ code: '10' }, false, false), 'unsure');
  assert.equal(afterFailedBuy({ code: '35' }, false, false), 'unsure');
  assert.equal(afterFailedBuy({ code: '2' }, false, false), 'failed');
});

test('notices a plan the store has and Tracery is not showing', () => {
  assert.deepEqual(activePlans(PLANS, [`${PRO}:monthly`]), ['pro']);
  assert.equal(isMissingPlan(PLANS, null, [PRO]), true);
  assert.equal(isMissingPlan(PLANS, 'starter', [PRO]), true);
  assert.equal(isMissingPlan(PLANS, 'pro', [PRO]), false);
  assert.equal(isMissingPlan(PLANS, null, []), false);
});

test('a British customer never sees dollars', () => {
  const pro = { identifier: PRO, priceString: '£26.99', currencyCode: 'GBP' };
  const topUp = { identifier: TOP_UP.productId, priceString: '$4.99', currencyCode: 'USD' };
  assert.equal(pickPrices(PLANS, uk, [pro, topUp], null)[TOP_UP.productId], '£4.99');
  assert.equal(pickPrices(PLANS, uk, [topUp], 'GBR')[TOP_UP.productId], '£4.99');
});

test('everyone else sees their own store price', () => {
  const pro = { identifier: PRO, priceString: '$29.99', currencyCode: 'USD' };
  assert.equal(pickPrices(PLANS, uk, [pro], 'USA')[PRO], '$29.99');
});
