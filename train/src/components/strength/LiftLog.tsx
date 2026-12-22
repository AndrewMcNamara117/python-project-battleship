import { More } from '@/components/ui/More';
import { Panel, PanelHeader } from '@/components/ui/Panel';
import { formatDayMonth } from '@/lib/domain/dates';
import { summariseSets, volumeKg } from '@/lib/domain/strength-log';
import type { StrengthSession } from '@/lib/domain/types';

/** What an athlete lifted, session by session, for the coach reading it back. */
export function LiftLog({ sessions, names }: { sessions: StrengthSession[]; names: Record<string, string> }) {
  return (
    <Panel className="p-5 sm:p-6">
      <PanelHeader label="Gym log" />
      {sessions.length ? (
        <>
          <Session s={sessions[0]} names={names} />
          {sessions.length > 1 && (
            <More label="Earlier sessions" className="mt-4 border-t border-hairline">
              <div className="space-y-6 pb-3">
                {sessions.slice(1).map((s) => (
                  <Session key={s.id} s={s} names={names} />
                ))}
              </div>
            </More>
          )}
        </>
      ) : (
        <p className="mt-4 text-[13px] text-ink-secondary">No strength sessions logged yet.</p>
      )}
    </Panel>
  );
}

function Session({ s, names }: { s: StrengthSession; names: Record<string, string> }) {
  const done = s.logs.filter((l) => l.completed);
  const ids = [...new Set(done.map((l) => l.exerciseId))];
  const volume = volumeKg(done);

  return (
      <div className="mt-3">
        <p className="im-mono flex justify-between gap-4 text-[11px] text-muted-2">
          <span>{formatDayMonth(s.date)}</span>
          {volume > 0 && <span>{volume.toLocaleString('en-IE')} kg lifted</span>}
        </p>
        <dl className="mt-3 space-y-2">
          {ids.map((id) => (
            <div key={id} className="grid gap-x-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <dt className="text-[14px] font-semibold">{names[id] ?? 'Exercise'}</dt>
              <dd className="im-mono text-[14px] text-muted">
                {summariseSets(
                  done.filter((l) => l.exerciseId === id).sort((a, b) => a.setIndex - b.setIndex),
                )}
              </dd>
            </div>
          ))}
        </dl>
        {s.notes && <p className="mt-3 text-[13px] leading-relaxed text-muted">{s.notes}</p>}
      </div>
  );
}
