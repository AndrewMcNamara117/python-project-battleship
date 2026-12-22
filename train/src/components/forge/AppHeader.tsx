import type { ReactNode } from 'react';

/**
 * APP HEADER — how every athlete screen opens: its name, and nothing in the way.
 *
 * `lead` explains the screen, so a phone skips it. When the line is an answer
 * rather than an explanation ("Yes, volume is building"), pass `answer`.
 */
export function AppHeader({
  title,
  lead,
  answer,
  action,
  figure,
}: {
  /** Kept so callers can say what the screen is; no longer drawn. */
  eyebrow?: string;
  title: ReactNode;
  lead?: ReactNode;
  answer?: ReactNode;
  action?: ReactNode;
  /** A single number that belongs to the whole screen. Desktop only. */
  figure?: { value: ReactNode; label: string };
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <h1 className="im-display text-[clamp(1.6rem,3.6vw,2.2rem)] text-ink">{title}</h1>
        {answer && <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-ink-secondary">{answer}</p>}
        {lead && (
          <p className="mt-2 hidden max-w-[60ch] text-[15px] leading-relaxed text-ink-secondary sm:block">{lead}</p>
        )}
      </div>
      {figure && (
        <div className="hidden text-right sm:block">
          <p className="im-figure text-[2rem]">{figure.value}</p>
          <p className="im-micro mt-1.5">{figure.label}</p>
        </div>
      )}
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}

/** Section divider inside a screen. Quieter than the page header. */
export function SectionHeading({
  label,
  action,
  className,
}: {
  label: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 ${className ?? ''}`}>
      <h2 className="im-micro-lg">{label}</h2>
      {action}
    </div>
  );
}
