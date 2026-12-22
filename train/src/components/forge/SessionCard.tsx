import type { ReactNode } from 'react';
import { Panel } from '@/components/ui/Panel';
import { StatusTag, sessionLabel, sessionTone } from '@/components/ui/StatusTag';
import { SessionGlyph } from './SessionGlyph';
import { formatDistance, formatMinutes, formatPaceRange } from '@/lib/domain/dates';
import { explainSession } from '@/lib/forge/assistant';
import { type ScheduledWorkout, type Units } from '@/lib/domain/types';
import { effortFeel, zoneBpm, zoneFeel } from '@/lib/domain/plain';

/**
 * SESSION CARD — a prescribed session, presented so the athlete can execute it.
 *
 * The order is the argument: what it is, why it exists, the numbers to hold,
 * then how to run it. Most training apps show the numbers and omit the reason —
 * the purpose line is the part that makes this Iron Miles, because it is the
 * part a coach would actually say.
 *
 * Completed sessions swap the prescription for what happened. A session that is
 * done is a record, not an instruction.
 */
export function SessionCard({
  workout,
  units = 'metric',
  purpose = true,
  children,
  size = 'default',
  className,
  maxHr,
}: {
  workout: ScheduledWorkout;
  units?: Units;
  /** The athlete's measured max, to put the zone in beats per minute. */
  maxHr?: number | null;
  /** The "why". Off in dense lists where it would repeat. */
  purpose?: boolean;
  children?: ReactNode;
  size?: 'default' | 'lead';
  className?: string;
}) {
  const isRest = workout.type === 'rest';
  const facts = [
    workout.distanceKm != null ? formatDistance(workout.distanceKm, units) : null,
    workout.durationMinutes != null ? formatMinutes(workout.durationMinutes) : null,
    workout.paceRange ? formatPaceRange(workout.paceRange, units) : null,
  ].filter(Boolean);
  // how it should feel first, then the number for anyone training by it
  const feel = [
    workout.hrZone != null
      ? [`Zone ${workout.hrZone}`, zoneFeel(workout.hrZone), zoneBpm(workout.hrZone, maxHr)].filter(Boolean).join(', ')
      : null,
    workout.rpeTarget != null ? `Effort ${workout.rpeTarget}/10, ${effortFeel(workout.rpeTarget)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Panel
      className={`flex flex-col ${size === 'lead' ? 'p-5 sm:p-8' : 'p-5 sm:p-6'} ${className ?? ''}`}
    >
      {/* what it is */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className={`im-display text-ink ${size === 'lead' ? 'text-[1.5rem]' : 'text-[1.2rem]'}`}>
            {workout.name}
          </h2>
          {!isRest && facts.length > 0 && (
            <p className="im-mono mt-2 text-[16px] font-semibold text-ink-body">{facts.join(' · ')}</p>
          )}
          {!isRest && feel && <p className="mt-1 text-[14px] leading-relaxed text-ink-secondary">{feel}</p>}
        </div>
        {workout.status === 'scheduled' ? (
          <SessionGlyph type={workout.type} status={workout.status} className="mt-1 shrink-0" />
        ) : (
          <StatusTag tone={sessionTone(workout.status)}>{sessionLabel(workout.status)}</StatusTag>
        )}
      </div>

      {/* why it exists, in one line */}
      {purpose && !isRest && (
        <p className="mt-4 text-[15px] leading-relaxed text-ink-body">{explainSession(workout)}</p>
      )}

      {/* how to run it. Strength is set out exercise by exercise in the player,
          so repeating its summary here only said the same thing three times */}
      {workout.type !== 'strength' && (
        <>
          {(workout.warmUp || workout.mainSet || workout.coolDown) && (
            <SessionStructure
              warmUp={workout.warmUp}
              mainSet={workout.mainSet}
              coolDown={workout.coolDown}
              className="mt-5"
            />
          )}
          {workout.notes && (
            <p className="mt-4 text-[14px] leading-relaxed text-ink-secondary">{workout.notes}</p>
          )}
        </>
      )}

      {workout.coachNote && (
        <div className="mt-5 rounded-xs bg-slate px-4 py-3.5">
          <p className="im-micro">From your coach</p>
          <p className="mt-1 text-[15px] leading-relaxed text-ink-body">{workout.coachNote}</p>
        </div>
      )}

      {children && <div className="mt-6">{children}</div>}
    </Panel>
  );
}

/**
 * SESSION STRUCTURE — warm-up, main set, cool-down.
 *
 * The main set carries the weight; the bookends are deliberately quieter. An
 * athlete scanning this on a phone at the trailhead needs the main set to be
 * the thing their eye lands on.
 */
export function SessionStructure({
  warmUp,
  mainSet,
  coolDown,
  className,
}: {
  warmUp?: string | null;
  mainSet?: string | null;
  coolDown?: string | null;
  className?: string;
}) {
  const rows = [
    { label: 'Warm-up', body: warmUp, lead: false },
    { label: 'Main set', body: mainSet, lead: true },
    { label: 'Cool-down', body: coolDown, lead: false },
  ].filter((r) => r.body);

  if (!rows.length) return null;

  return (
    <div className={`flex flex-col gap-4 ${className ?? ''}`}>
      {rows.map((r) => (
        <div key={r.label} className="flex flex-col gap-1.5 sm:flex-row sm:gap-5">
          <p className="im-micro shrink-0 sm:w-24 sm:pt-1">{r.label}</p>
          <p
            className={`text-[14px] leading-relaxed ${
              r.lead ? 'text-ink-body' : 'text-ink-secondary'
            }`}
          >
            {r.body}
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * SESSION ROW — the compact form, for lists and calendars.
 * Same information hierarchy, one line.
 */
export function SessionRow({
  workout,
  units = 'metric',
  showDate,
}: {
  workout: ScheduledWorkout;
  units?: Units;
  showDate?: string;
}) {
  const missed = workout.status === 'missed';

  return (
    <div className="flex items-center gap-3.5">
      <SessionGlyph type={workout.type} status={workout.status} className="shrink-0" />
      <span className="min-w-0 flex-1">
        {showDate && <span className="im-micro block text-[9px]">{showDate}</span>}
        <span
          className={`block truncate text-[15px] font-semibold ${
            missed ? 'text-ink-tertiary line-through' : 'text-ink-body'
          }`}
        >
          {workout.name}
        </span>
        <span className="im-mono mt-0.5 block text-[13px] text-ink-secondary">
          {workout.type === 'rest'
            ? 'Rest'
            : [
                workout.distanceKm != null ? formatDistance(workout.distanceKm, units) : null,
                workout.durationMinutes != null ? formatMinutes(workout.durationMinutes) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
        </span>
      </span>
    </div>
  );
}
