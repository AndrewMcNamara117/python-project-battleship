import type { Metadata } from 'next';
import { AppPage, PageHeader } from '@/components/app/PageHeader';
import { Rise } from '@/components/motion/Rise';
import { Badge } from '@/components/ui/Badge';
import { ButtonLink } from '@/components/ui/Button';
import { Panel, PanelHeader } from '@/components/ui/Panel';
import { formatPrice, isLiveSubscription, PACKAGES, packageByCode } from '@/data/packages';
import { requireSession } from '@/lib/auth';
import { getRepo } from '@/lib/data';
import { formatDate } from '@/lib/domain/dates';
import { hasStripe } from '@/lib/env';
import { BillingActions } from './BillingActions';

export const metadata: Metadata = { title: 'Billing' };

const NOTICE: Record<string, string> = {
  success: 'Payment received. Your plan shows here as soon as Stripe confirms it, usually within a minute.',
  cancelled: 'Checkout was cancelled. Nothing was charged.',
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const { checkout } = await searchParams;
  const notice = checkout ? NOTICE[checkout] : undefined;
  const session = await requireSession();
  const repo = await getRepo();
  const subscription = await repo.getSubscription(session.userId);
  const pkg = subscription ? packageByCode(subscription.packageCode) : undefined;
  const hasPlan = isLiveSubscription(subscription?.status);

  return (
    <AppPage>
      <PageHeader
        eyebrow="Account"
        title="Billing"
        lead="Monthly, cancel any time. Coaching runs to the end of the period you have paid for."
        action={
          <ButtonLink href="/app/profile" variant="ghost" size="sm">
            Back to profile
          </ButtonLink>
        }
      />

      <div className="mt-8 grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
        <Rise>
          <Panel edge className="p-6 sm:p-8">
            <PanelHeader
              label="Current plan"
              action={
                subscription ? (
                  <Badge tone={subscription.status === 'active' ? 'green' : 'warn'}>
                    {subscription.status.replace('_', ' ')}
                  </Badge>
                ) : (
                  <Badge tone="neutral">None</Badge>
                )
              }
            />

            <h2 className="im-display mt-6 text-[clamp(1.5rem,3vw,2rem)]">
              {subscription ? (pkg?.name ?? subscription.packageCode) : 'No plan yet'}
            </h2>
            {subscription ? (
              <p className="im-mono mt-3 text-[15px] font-extrabold text-green">
                {formatPrice(subscription.priceCents, subscription.currency)} / month
              </p>
            ) : (
              <p className="mt-3 text-[13px] text-muted">Pick the one you agreed with your coach.</p>
            )}
            {notice && (
              <p role="status" className="mt-5 border-l-2 border-mint pl-4 text-[13px] leading-relaxed">
                {notice}
              </p>
            )}

            {subscription?.currentPeriodEnd && (
              <p className="mt-4 text-[13px] text-muted">
                {subscription.cancelAtPeriodEnd ? 'Access ends on ' : 'Renews on '}
                {formatDate(subscription.currentPeriodEnd.slice(0, 10), {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
                .
              </p>
            )}

            {subscription?.status === 'past_due' && (
              <div className="mt-6 border border-alert/40 bg-alert/8 p-5">
                <p className="im-micro text-alert">Payment failed</p>
                <p className="mt-2 text-[13px] leading-relaxed text-white">
                  Your last payment did not go through. Update your card to keep coaching active —
                  your programme and history are untouched in the meantime.
                </p>
              </div>
            )}

            <div className="mt-8 border-t border-line pt-7">
              {hasStripe ? (
                <BillingActions
                  hasPlan={hasPlan}
                  hasAccount={Boolean(subscription?.stripeCustomerId)}
                  plans={PACKAGES.filter((p) => p.available).map((p) => ({
                    code: p.code,
                    name: p.name,
                    position: p.position,
                    price: formatPrice(p.priceCents, p.currency),
                  }))}
                />
              ) : (
                <div>
                  {/* an athlete is told what they can do; the keys are the operator's business (README › Stripe) */}
                  <p className="im-micro text-warn">Online billing is not open yet</p>
                  <p className="mt-2.5 max-w-[56ch] text-[13px] leading-relaxed text-muted">
                    Card payments and invoices will be managed here. Until then, your coach handles billing
                    directly — nothing is charged through this page.
                  </p>
                </div>
              )}
            </div>
          </Panel>
        </Rise>

        <div className="space-y-5">
          {pkg && <Rise delay={60}>
            <Panel className="p-6">
              <PanelHeader label="What's included" />
              <ul className="mt-5 space-y-3">
                {pkg.includes.map((item) => (
                  <li key={item} className="flex gap-3 text-[13px] leading-relaxed text-white">
                    <span aria-hidden className="mt-2 block h-px w-4 shrink-0 bg-green" />
                    {item}
                  </li>
                ))}
              </ul>
            </Panel>
          </Rise>}

          <Rise delay={100}>
            <Panel className="p-6">
              <PanelHeader label="Pausing and cancelling" />
              <p className="mt-4 text-[13px] leading-relaxed text-muted">
                Pause if you are injured, travelling or life has got in the way — your programme,
                history and analytics stay exactly where you left them.
              </p>
              <p className="mt-4 text-[13px] leading-relaxed text-muted">
                Cancel and coaching runs to the end of the current period. No notice period, no exit
                conversation, and your data is still yours to export.
              </p>
            </Panel>
          </Rise>
        </div>
      </div>
    </AppPage>
  );
}
