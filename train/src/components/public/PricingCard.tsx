import { ButtonLink } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Panel } from '@/components/ui/Panel';
import { formatPrice, PACKAGES, type CoachingPackage } from '@/data/packages';

/** Every plan side by side, with the terms they share said once. */
export function PricingGrid() {
  return (
    <div>
      <div className="grid gap-5 lg:grid-cols-3">
        {PACKAGES.filter((p) => p.available).map((p) => (
          <PricingCard key={p.code} pkg={p} />
        ))}
      </div>
      <p className="mt-6 text-center text-[13px] leading-relaxed text-muted">
        Billed monthly. Cancel any time. Coaching starts with a short application, and nothing is charged until
        we have both agreed to start.
      </p>
    </div>
  );
}

function PricingCard({ pkg, cta = '/apply' }: { pkg: CoachingPackage; cta?: string }) {
  return (
    <Panel edge={Boolean(pkg.badge)} className="im-topo flex h-full flex-col p-7 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="im-display text-[clamp(1.5rem,3vw,2rem)]">{pkg.name}</h3>
          <p className="mt-2 max-w-[36ch] text-[14px] text-green">{pkg.position}</p>
        </div>
        {pkg.badge && <Badge tone="green">{pkg.badge}</Badge>}
      </div>

      <div className="mt-8 flex items-baseline gap-2">
        <span className="im-mono im-display text-[clamp(2.6rem,6vw,3.6rem)]">
          {formatPrice(pkg.priceCents, pkg.currency)}
        </span>
        <span className="text-[13px] font-bold uppercase tracking-[0.18em] text-muted-2">
          / {pkg.interval}
        </span>
      </div>

      <p className="mt-6 max-w-[54ch] text-[15px] leading-relaxed text-muted">{pkg.summary}</p>

      <ul className="mt-8 space-y-3">
        {pkg.includes.map((item) => (
          <li key={item} className="flex gap-3 text-[14px] leading-relaxed text-white">
            <span aria-hidden className="mt-2 block h-0.5 w-4 shrink-0 bg-green" />
            <span>{item}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto flex flex-wrap gap-3 pt-9">
        <ButtonLink href={cta} size="lg">
          Apply for coaching
        </ButtonLink>
      </div>

    </Panel>
  );
}
