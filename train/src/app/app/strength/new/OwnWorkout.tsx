'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { startOwnWorkout } from '@/app/actions/training';
import { PlanBuilder, rowsToEdits, type BuilderRow } from '@/components/strength/PlanBuilder';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import type { ExerciseOption } from '@/lib/domain/workout-plan';

/** Put a workout together and start it. */
export function OwnWorkout({
  options,
  initialName,
  initialRows,
}: {
  options: ExerciseOption[];
  initialName: string;
  initialRows: BuilderRow[];
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const begin = () =>
    start(async () => {
      setError(null);
      const result = await startOwnWorkout({ name, plan: rowsToEdits(rows) });
      if (result.ok && result.id) router.push(`/app/strength?own=${encodeURIComponent(result.id)}`);
      else setError(result.message);
    });

  return (
    <div className="mx-auto mt-5 max-w-[640px] space-y-4">
      <Field label="Name">
        {(p) => (
          <Input {...p} className="text-[16px]" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="My workout" />
        )}
      </Field>
      <PlanBuilder rows={rows} onChange={setRows} options={options} />
      {error && (
        <p role="alert" className="text-[14px] font-semibold text-status-missed">
          {error}
        </p>
      )}
      {rows.length > 0 && (
        <Button size="lg" className="w-full" onClick={begin} disabled={pending}>
          {pending ? 'Starting…' : 'Start workout'}
        </Button>
      )}
      <p className="text-center text-[13px] leading-relaxed text-ink-secondary">
        Your coach can see it, marked as your own. It doesn’t replace anything on your plan.
      </p>
    </div>
  );
}
