'use client';

import { useState } from 'react';
import { ExercisePicker } from './ExercisePicker';
import { Button } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { MAX_EXERCISES, MAX_SETS, planItem, type ExerciseOption } from '@/lib/domain/workout-plan';

/** One exercise while a session is being put together. Numbers stay text until saved. */
export interface BuilderRow {
  exerciseId: string;
  name: string;
  sets: number;
  reps: string;
  rest: string;
  notes: string;
}

export function rowFor(e: ExerciseOption): BuilderRow {
  const p = planItem(e);
  return { exerciseId: p.exerciseId, name: p.name, sets: p.sets, reps: p.reps, rest: String(p.restSeconds ?? 0), notes: '' };
}

/** What the server is sent for these rows. */
export const rowsToEdits = (rows: BuilderRow[]) =>
  rows.map((r) => {
    const rest = Number(r.rest);
    return {
      exerciseId: r.exerciseId,
      sets: r.sets,
      reps: r.reps,
      restSeconds: r.rest.trim() === '' || !Number.isFinite(rest) ? undefined : rest > 0 ? rest : null,
      notes: r.notes,
    };
  });

/**
 * The exercises of a session, in order: pick, set, reorder, remove.
 *
 * Shared by the coach writing a session and an athlete making their own, so
 * the two can never drift into different ideas of what a session is.
 */
export function PlanBuilder({
  rows,
  onChange,
  options,
  withNotes = false,
}: {
  rows: BuilderRow[];
  onChange: (rows: BuilderRow[]) => void;
  options: ExerciseOption[];
  withNotes?: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const used = new Set(rows.map((r) => r.exerciseId));

  const edit = (i: number, part: Partial<BuilderRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...part } : r)));
  const move = (i: number, by: number) => {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <ol className="space-y-3">
          {rows.map((r, i) => (
            <li key={r.exerciseId}>
              <Panel className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 text-[16px] font-semibold leading-snug text-ink">{r.name}</p>
                  <div className="flex shrink-0">
                    <IconButton label={`Move ${r.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </IconButton>
                    <IconButton label={`Move ${r.name} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </IconButton>
                    <IconButton label={`Remove ${r.name}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                      ×
                    </IconButton>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-end gap-3">
                  <div>
                    <span className="text-[13px] text-ink-secondary">Sets</span>
                    <div className="mt-1 flex items-center rounded-xs bg-slate">
                      <IconButton label={`Fewer sets of ${r.name}`} disabled={r.sets <= 1} onClick={() => edit(i, { sets: r.sets - 1 })}>
                        −
                      </IconButton>
                      <span className="im-mono w-5 text-center text-[17px] font-semibold text-ink" aria-live="polite">
                        {r.sets}
                      </span>
                      <IconButton label={`More sets of ${r.name}`} disabled={r.sets >= MAX_SETS} onClick={() => edit(i, { sets: r.sets + 1 })}>
                        +
                      </IconButton>
                    </div>
                  </div>
                  <SmallInput label="Reps" name={`Reps of ${r.name}`} value={r.reps} maxLength={40} onChange={(reps) => edit(i, { reps })} />
                  <SmallInput
                    label="Rest (sec)"
                    name={`Rest after ${r.name} in seconds`}
                    value={r.rest}
                    maxLength={3}
                    numeric
                    onChange={(rest) => edit(i, { rest: rest.replace(/\D/g, '') })}
                  />
                </div>
                {withNotes && (
                  <div className="mt-3">
                    <SmallInput
                      label="Note for the client (optional)"
                      name={`Note on ${r.name}`}
                      value={r.notes}
                      maxLength={300}
                      left
                      onChange={(notes) => edit(i, { notes })}
                    />
                  </div>
                )}
              </Panel>
            </li>
          ))}
        </ol>
      )}

      {picking ? (
        <ExercisePicker
          title="Add an exercise"
          options={options.filter((o) => !used.has(o.id))}
          onPick={(e) => {
            onChange([...rows, rowFor(e)]);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      ) : (
        rows.length < MAX_EXERCISES && (
          <Button type="button" variant="ghost" size="lg" className="w-full" onClick={() => setPicking(true)}>
            + Add an exercise
          </Button>
        )
      )}
    </div>
  );
}

function IconButton({ label, children, ...rest }: { label: string; children: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="size-11 rounded-xs text-[18px] font-semibold text-ink-secondary transition-colors hover:text-mint disabled:opacity-30"
      {...rest}
    >
      {children}
    </button>
  );
}

function SmallInput({
  label,
  name,
  value,
  onChange,
  maxLength,
  numeric,
  left,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  maxLength: number;
  numeric?: boolean;
  left?: boolean;
}) {
  return (
    <label className="block min-w-0 text-[13px] text-ink-secondary">
      {label}
      <input
        aria-label={name}
        inputMode={numeric ? 'numeric' : undefined}
        autoComplete="off"
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        className={`mt-1 h-11 w-full rounded-xs border border-transparent bg-slate px-3 text-[16px] font-semibold text-ink focus:border-mint focus:outline-none ${
          left ? '' : 'text-center'
        }`}
      />
    </label>
  );
}
