import type { ReactNode } from 'react';

export function PageHeader({
  title,
  lead,
  action,
}: {
  /** Kept so callers can say what the screen is; no longer drawn. */
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="im-display text-[clamp(1.6rem,3.6vw,2.2rem)] text-ink">{title}</h1>
        {lead && <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-secondary">{lead}</p>}
      </div>
      {action}
    </div>
  );
}

export function AppPage({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-5 sm:py-8 lg:px-8 lg:py-10">{children}</div>;
}
