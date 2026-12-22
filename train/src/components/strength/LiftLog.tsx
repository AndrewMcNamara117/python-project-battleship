import { Panel, PanelHeader } from '@/components/ui/Panel';
import { formatDayMonth } from '@/lib/domain/dates';
import { describeSet, volumeKg } from '@/lib/domain/strength-log';
import type { StrengthSession } from '@/lib/domain/types';

/** What an athlete lifted, session by session, for the coach reading it back. */
export function LiftLog({ sessions, names }: { sessions: StrengthSession[]; names: Record<string, string> }) {
  return (
    <Panel className="p-6 sm:p-8">
      <PanelHeader label="Gym log" />
      {sessions.length ? (
        <ul className="mt-5 space-y-6">
          {sessions.map((s) => {
            const done = s.logs.filter((l) => l.completed);
            const ids = [...new Set(done.map((l) => l.exerciseId))];
            const volume = volumeKg(done);
            return (
              <li key={s.id} className="border-b border-line pb-5 last:border-b-0 last:pb-0">
                <p className="im-mono flex justify-between gap-4 text-[11px] text-muted-2">
                  <span>{formatDayMonth(s.date)}</span>
                  {volume > 0 && <span>{volume.toLocaleString('en-IE')} kg lifted</span>}
                </p>
                <dl className="mt-3 space-y-2">
                  {ids.map((id) => (
                    <div key={id} className="grid gap-x-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                      <dt className="text-[13px] font-bold">{names[id] ?? 'Exercise'}</dt>
                      <dd className="im-mono text-[12px] text-muted">
                        {done
                          .filter((l) => l.exerciseId === id)
                          .sort((a, b) => a.setIndex - b.setIndex)
                          .map(describeSet)
                          .join(' · ')}
                      </dd>
                    </div>
                  ))}
                </dl>
                {s.notes && <p className="mt-3 text-[13px] leading-relaxed text-muted">{s.notes}</p>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 text-[13px] text-ink-secondary">No strength sessions logged yet.</p>
      )}
    </Panel>
  );
}
