'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveStrengthTemplate } from '@/app/actions/library';
import { PlanBuilder, rowsToEdits, type BuilderRow } from '@/components/strength/PlanBuilder';
import { Button } from '@/components/ui/Button';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Panel } from '@/components/ui/Panel';
import { DEFAULT_REPS, toOption } from '@/lib/domain/workout-plan';
import type { StrengthExercise, StrengthTemplate } from '@/lib/domain/library';
import { STRENGTH_CATEGORY_LABELS } from '@/lib/domain/types';

/**
 * Write a gym session: a name, its exercises, and optionally whose plan it
 * goes on. `copy` opens a session the coach cannot edit as a new one of theirs.
 */
export function StrengthSessionEditor({
  template,
  copy = false,
  exercises,
  athletes,
  forAthleteId,
  onDone,
}: {
  template?: StrengthTemplate;
  copy?: boolean;
  exercises: StrengthExercise[];
  athletes: { id: string; name: string }[];
  forAthleteId?: string;
  onDone: (message?: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(template ? (copy ? `${template.name} (mine)` : template.name) : '');
  const [category, setCategory] = useState<string>(template?.category ?? 'foundation');
  const [description, setDescription] = useState(template?.description ?? '');
  const [rows, setRows] = useState<BuilderRow[]>(() =>
    (template?.components ?? []).flatMap((c) => {
      const id = c.strengthExerciseId;
      if (!id) return [];
      return [{
        exerciseId: id,
        name: exercises.find((e) => e.id === id)?.name ?? c.label ?? 'Exercise',
        sets: c.sets ?? 3,
        reps: c.reps ?? DEFAULT_REPS,
        rest: String(c.restSeconds ?? 0),
        notes: c.notes ?? '',
      }];
    }),
  );
  const [give, setGive] = useState(Boolean(forAthleteId && !template));
  const [athleteId, setAthleteId] = useState(forAthleteId ?? athletes[0]?.id ?? '');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));

  const save = () =>
    startTransition(async () => {
      setError(null);
      const result = await saveStrengthTemplate({
        id: copy ? undefined : template?.id,
        name,
        category,
        description,
        exercises: rowsToEdits(rows),
        addTo: give && athleteId ? { athleteId, date } : null,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
      onDone(result.message);
    });

  return (
    <div className="mx-auto max-w-[640px] space-y-4">
      <Panel className="space-y-5 p-5 sm:p-6">
        <h2 className="im-display text-[1.25rem]">{template && !copy ? 'Edit session' : 'New session'}</h2>
        <Field label="Name">
          {(p) => (
            <Input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Upper A" />
          )}
        </Field>
        <Field label="Kind of session">
          {(p) => (
            <Select {...p} value={category} onChange={(e) => setCategory(e.target.value)}>
              {Object.entries(STRENGTH_CATEGORY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="What it’s for (optional)">
          {(p) => (
            <Textarea {...p} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
          )}
        </Field>
      </Panel>

      <PlanBuilder rows={rows} onChange={setRows} options={exercises.filter((e) => !e.archivedAt).map(toOption)} withNotes />

      {athletes.length > 0 && (
        <Panel className="p-5 sm:p-6">
          <Checkbox label="Add it to a client’s plan now" checked={give} onChange={(e) => setGive(e.target.checked)} />
          {give && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Client">
                {(p) => (
                  <Select {...p} value={athleteId} onChange={(e) => setAthleteId(e.target.value)}>
                    {athletes.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Day" hint="It replaces an unfinished gym session on that day.">
                {(p) => <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
              </Field>
            </div>
          )}
        </Panel>
      )}

      {template && !copy && (
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          Clients who already have this session keep the version they were given.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[14px] font-semibold text-status-missed">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="button" variant="ghost" size="lg" onClick={() => onDone()} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" size="lg" className="flex-1" onClick={save} disabled={pending}>
          {pending ? 'Saving…' : 'Save session'}
        </Button>
      </div>
    </div>
  );
}
