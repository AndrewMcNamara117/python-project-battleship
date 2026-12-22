import type { SubscriptionStatus } from '@/lib/domain/types';

/**
 * Coaching packages.
 *
 * The three plans on ironmiles.ie/coaching, at the same prices and with the
 * same promises: change one and change the other. Each maps to one Stripe
 * price via `stripePriceEnv`. The amount Stripe charges is the one set on that
 * price in Stripe; `priceCents` here is only what the pages say.
 */
export interface CoachingPackage {
  code: string;
  name: string;
  position: string;
  priceCents: number;
  currency: 'eur';
  interval: 'month';
  /** Name of the env var holding this tier's Stripe price id. */
  stripePriceEnv: string;
  badge: string | null;
  summary: string;
  includes: string[];
  available: boolean;
}

export const PACKAGES: CoachingPackage[] = [
  {
    code: 'foundation',
    name: 'Foundation',
    position: 'For building the base.',
    priceCents: 9900,
    currency: 'eur',
    interval: 'month',
    stripePriceEnv: 'STRIPE_PRICE_FOUNDATION',
    badge: null,
    summary: 'A base that holds: strength, structure and momentum that stick.',
    includes: [
      'Personalised monthly programme, updated as you progress',
      'Your training in the Iron Miles app',
      'Monthly check-in and progress review',
      'Form and technique feedback by video',
      'A direct line for your questions',
    ],
    available: true,
  },
  {
    code: 'event_ready',
    name: 'Event Ready',
    position: 'For a race on the calendar.',
    priceCents: 14900,
    currency: 'eur',
    interval: 'month',
    stripePriceEnv: 'STRIPE_PRICE_EVENT_READY',
    badge: 'Most chosen',
    summary: 'You stand on the start line prepared, paced and confident.',
    includes: [
      'Everything in Foundation',
      'A plan built around your event: 70.3, marathon or ultra',
      'Fortnightly check-ins and plan adjustments',
      'Pacing, fuelling and race-day strategy',
      'Taper and peak so you arrive ready, not wrecked',
    ],
    available: true,
  },
  {
    code: 'full_transform',
    name: 'Full Transform',
    position: 'For the complete rebuild.',
    priceCents: 24900,
    currency: 'eur',
    interval: 'month',
    stripePriceEnv: 'STRIPE_PRICE_FULL_TRANSFORM',
    badge: null,
    summary: 'A rebuilt engine, body, endurance and head, that outlasts the plan.',
    includes: [
      'Everything in Event Ready',
      'Weekly 1:1 call: training and the mental side',
      'Fully bespoke strength, endurance and mindset work',
      'WhatsApp access for the day-to-day',
      'Accountability that won’t let you drift',
    ],
    available: true,
  },
];

/** A subscription Stripe is still billing for, or will again. A second one would charge twice. */
export function isLiveSubscription(status: SubscriptionStatus | null | undefined): boolean {
  return status === 'active' || status === 'trialing' || status === 'past_due' || status === 'paused';
}

/** Server only: which plan a Stripe price belongs to, or undefined for one this app does not know. */
export function packageByPriceId(priceId: string | null | undefined): CoachingPackage | undefined {
  return priceId ? PACKAGES.find((p) => process.env[p.stripePriceEnv] === priceId) : undefined;
}

export function packageByCode(code: string): CoachingPackage | undefined {
  return PACKAGES.find((p) => p.code === code);
}

export function formatPrice(cents: number, currency = 'eur'): string {
  return new Intl.NumberFormat('en-IE', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
