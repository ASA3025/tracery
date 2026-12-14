/** Single source of truth for plans shown in the app. Must match RevenueCat product ids. */
export type PlanId = 'starter' | 'pro' | 'studio';

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  price: string;
  monthlyStencils: number;
  artists: number;
  productId: string;
};

export const PLANS: Plan[] = [
  { id: 'starter', name: 'Starter', tagline: '20 AI stencils a month', price: '£12.99', monthlyStencils: 20, artists: 1, productId: 'tracery_starter_monthly' },
  { id: 'pro', name: 'Pro', tagline: '100 AI stencils a month', price: '£26.99', monthlyStencils: 100, artists: 1, productId: 'tracery_pro_monthly' },
  { id: 'studio', name: 'Studio', tagline: '2 artists, 120 AI stencils each', price: '£62.99', monthlyStencils: 120, artists: 2, productId: 'tracery_studio_monthly' },
];

export const TOP_UP = { productId: 'tracery_topup_10', stencils: 10, price: '£4.99' } as const;

export const planById = (id: PlanId | null | undefined) => PLANS.find((p) => p.id === id) ?? null;
