import { More } from '@/components/ui/More';
import { Panel, PanelHeader } from '@/components/ui/Panel';
import { formatDayMonth } from '@/lib/domain/dates';
import { summariseSets, volumeKg } from '@/lib/domain/strength-log';
import type { StrengthSession } from '@/lib/domain/types';
import { changesIn } from '@/lib/domain/workout-plan';

interface Names {
  /** Exercise names by id. */
  names: Record<string, string>;
  /** Planned session names by id. */
  titles: Record<string, string>;
}

/**
 * What an athlete lifted, session by session, for the coach reading it back.
 *
 * The plan and the athlete's own workouts are never mixed: one says how the
 * prescription is going, the other is extra load the coach did not set.
 */
export function LiftLog({ sessions, ...read }: { sessions: StrengthSession[] } & Names) {
  const own = sessions.filter((s) => s.isOwn);
  return (
    <div className="min-w-0 space-y-4">
      <Group label="Gym sessions from the plan" sessions={sessions.filter((s) => !s.isOwn)} {...read} />
      {own.length > 0 && <Group label="Their own workouts" sessions={own} {...read} />}
    </div>
  );
}

function Group({ label, sessions, ...read }: { label: string; sessions: StrengthSession[] } & Names) {
  return (
    <Panel className="p-5 sm:p-6">
      <PanelHeader label={label} />
      {sessions.length ? (
        <>
          <Session s={sessions[0]} {...read} />
          {sessions.length > 1 && (
            <More label="Earlier sessions" className="mt-4 border-t border-hairline">
              <div className="space-y-6 pb-3">
                {sessions.slice(1).map((s) => (
                  <Session key={s.id} s={s} {...read} />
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

function Session({ s, names, titles }: { s: StrengthSession } & Names) {
  const done = s.logs.filter((l) => l.completed);
  const ids = [...new Set(done.map((l) => l.exerciseId))];
  const volume = volumeKg(done);
  const called = new Map((s.plan ?? []).map((p) => [p.exerciseId, p.name]));
  const title = s.isOwn ? s.name : s.scheduledWorkoutId ? titles[s.scheduledWorkoutId] : null;
  const changes = s.isOwn ? [] : changesIn(s.plan ?? []);

  return (
      <div className="mt-3">
        {title && <p className="text-[16px] font-semibold text-ink">{title}</p>}
        <p className="im-mono flex justify-between gap-4 text-[11px] text-muted-2">
          <span>
            {formatDayMonth(s.date)}
            {s.status !== 'completed' && ' · not finished'}
          </span>
          {volume > 0 && <span>{volume.toLocaleString('en-IE')} kg lifted</span>}
        </p>
        {changes.length > 0 && (
          <div className="mt-3 rounded-xs bg-slate px-4 py-3">
            <p className="text-[13px] font-semibold text-ink-secondary">Changed from the plan</p>
            <ul className="mt-1 space-y-0.5 text-[14px] text-ink-body">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        <dl className="mt-3 space-y-2">
          {ids.map((id) => (
            <div key={id} className="grid gap-x-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <dt className="text-[14px] font-semibold">{names[id] ?? called.get(id) ?? 'Exercise'}</dt>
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
