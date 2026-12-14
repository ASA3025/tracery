/** Must match the app's src/lib/plans.ts and the RevenueCat product ids. */
export type PlanId = 'starter' | 'pro' | 'studio';

export const PLANS: Record<PlanId, { monthlyStencils: number; artists: number; productId: string }> = {
  starter: { monthlyStencils: 20, artists: 1, productId: 'tracery_starter_monthly' },
  pro: { monthlyStencils: 100, artists: 1, productId: 'tracery_pro_monthly' },
  // Studio: 2 artists x 120. One login shares the pool of 240 until seats exist.
  studio: { monthlyStencils: 240, artists: 2, productId: 'tracery_studio_monthly' },
};

export const TOP_UP = { productId: 'tracery_topup_10', stencils: 10 };

export function planForProduct(productId: string): PlanId | null {
  const id = productId.split(':')[0]; // Google returns "product:base-plan"
  for (const [plan, p] of Object.entries(PLANS)) if (p.productId === id) return plan as PlanId;
  return null;
}
