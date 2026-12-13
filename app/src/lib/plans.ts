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
  { id: 'starter', name: 'Starter', tagline: '25 AI stencils a month', price: '£9.99', monthlyStencils: 25, artists: 1, productId: 'tracery_starter_monthly' },
  { id: 'pro', name: 'Pro', tagline: '100 AI stencils a month', price: '£22.99', monthlyStencils: 100, artists: 1, productId: 'tracery_pro_monthly' },
  { id: 'studio', name: 'Studio', tagline: '2 artists, 150 AI stencils each', price: '£54.99', monthlyStencils: 150, artists: 2, productId: 'tracery_studio_monthly' },
];

export const TOP_UP = { productId: 'tracery_topup_10', stencils: 10, price: '£3.99' } as const;

export const planById = (id: PlanId | null | undefined) => PLANS.find((p) => p.id === id) ?? null;
