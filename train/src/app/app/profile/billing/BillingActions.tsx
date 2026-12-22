'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';

async function post(path: string, packageCode?: string): Promise<{ url?: string; error?: string }> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ packageCode }),
  });
  return response.json().catch(() => ({ error: 'Something went wrong' }));
}

export interface PlanChoice {
  code: string;
  name: string;
  position: string;
  price: string;
}

export function BillingActions({
  hasPlan,
  hasAccount,
  plans,
}: {
  /** Stripe is billing them now: changes happen in the portal, never in a second checkout. */
  hasPlan: boolean;
  /** They have a Stripe account, live plan or not, so old invoices are there. */
  hasAccount: boolean;
  plans: PlanChoice[];
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go(path: string, label: string, packageCode?: string) {
    setBusy(label);
    setError(null);
    const result = await post(path, packageCode);
    if (result.url) {
      window.location.href = result.url;
      return;
    }
    setError(result.error ?? 'Something went wrong');
    setBusy(null);
  }

  return (
    <div>
      {!hasPlan && (
        <ul className="mb-6 space-y-3">
          {plans.map((p) => (
            <li
              key={p.code}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xs border border-hairline-strong p-4"
            >
              <span>
                <span className="block text-[15px] font-bold">{p.name}</span>
                <span className="mt-1 block text-[12px] text-muted">{p.position}</span>
                <span className="im-mono mt-2 block text-[13px] font-extrabold text-green">{p.price} / month</span>
              </span>
              <Button
                size="sm"
                disabled={busy !== null}
                aria-label={`Start ${p.name}`}
                onClick={() => go('/api/stripe/checkout', p.code, p.code)}
              >
                {busy === p.code ? 'Opening…' : 'Start'}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {hasAccount && (
        <Button
          variant={hasPlan ? 'solid' : 'ghost'}
          disabled={busy !== null}
          onClick={() => go('/api/stripe/portal', 'portal')}
        >
          {busy === 'portal' ? 'Opening…' : hasPlan ? 'Manage billing' : 'Past invoices'}
        </Button>
      )}

      {error && (
        <p role="alert" className="mt-4 text-[13px] font-bold leading-relaxed text-alert">
          {error}
        </p>
      )}

      <p className="mt-5 text-[11px] leading-relaxed text-muted-2">
        Card details are handled entirely by Stripe and never reach Iron Miles systems. Cancelling,
        pausing, updating your card and downloading invoices all happen in Stripe&apos;s own portal.
      </p>
    </div>
  );
}
