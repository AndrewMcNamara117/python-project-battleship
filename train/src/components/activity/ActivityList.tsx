import Link from 'next/link';
import type { Activity } from '@/lib/activity/types';
import { formatDayMonth, formatDuration, formatPace } from '@/lib/domain/dates';
import type { Units } from '@/lib/domain/types';
import { distanceLabel } from './ActivityPanels';
import { RouteMap } from './RouteMap';

/** A list of activities: thumbnail, name, figures, and a word only when it missed the plan. */
export function ActivityList({
  activities,
  units,
  hrefFor,
}: {
  activities: Activity[];
  units: Units;
  hrefFor: (a: Activity) => string;
}) {
  return (
    <ul className="divide-y divide-hairline overflow-hidden rounded-md bg-charcoal">
      {activities.map((a) => (
        <li key={a.id}>
          <Link
            href={hrefFor(a)}
            className="group grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-4 bg-charcoal px-3 py-3 transition-colors hover:bg-slate focus-visible:bg-slate sm:grid-cols-[6rem_minmax(0,1fr)] sm:px-4"
          >
            <RouteMap route={a.route} trimM={a.privacyTrimM} label="" compact height={52} className="h-[52px] w-full overflow-hidden rounded-xs" />
            <div className="min-w-0">
              <p className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[15px] font-semibold text-ink group-hover:text-mint">{a.name}</span>
                <span className="shrink-0 text-[13px] text-ink-tertiary">{formatDayMonth(a.localDate)}</span>
              </p>
              <p className="mt-0.5 text-[14px] tabular-nums text-ink-secondary">
                <span className="font-semibold text-ink-body">{distanceLabel(a.distanceM, units)}</span> ·{' '}
                {formatPace(a.avgPaceSecPerKm, units)} · {formatDuration(a.movingS)}
              </p>
              {/* only the exception is worth a line: most runs are on the plan */}
              {!a.scheduledWorkoutId && <p className="mt-0.5 text-[13px] text-status-progress">Not on your plan</p>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
