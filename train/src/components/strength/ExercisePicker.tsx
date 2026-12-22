'use client';

import { useMemo, useRef, useState, useEffect } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Panel } from '@/components/ui/Panel';
import type { MovementPattern } from '@/lib/domain/library';
import { searchExercises, type ExerciseOption } from '@/lib/domain/workout-plan';

const AREAS = ['Legs', 'Push', 'Pull', 'Core', 'Other'] as const;
type Area = (typeof AREAS)[number];

const AREA_OF: Partial<Record<MovementPattern, Area>> = {
  squat: 'Legs',
  hinge: 'Legs',
  lunge: 'Legs',
  calf: 'Legs',
  push: 'Push',
  pull: 'Pull',
  core: 'Core',
  stability: 'Core',
  carry: 'Core',
};
const areaOf = (e: ExerciseOption): Area => (e.movementPattern && AREA_OF[e.movementPattern]) || 'Other';

/**
 * Pick one exercise. With `suggested`, those come first and the rest wait
 * behind a search — a swap is usually one of the first three.
 */
export function ExercisePicker({
  title,
  options,
  suggested,
  onPick,
  onClose,
}: {
  title: string;
  options: ExerciseOption[];
  suggested?: ExerciseOption[];
  onPick: (e: ExerciseOption) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [area, setArea] = useState<Area | null>(null);
  const [all, setAll] = useState(!suggested?.length);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // the list replaces what was on screen, so bring it into view and say where we are
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  const found = useMemo(
    () => searchExercises(options, text).filter((e) => !area || areaOf(e) === area),
    [options, text, area],
  );
  const list = !all && !text.trim() && suggested ? suggested.slice(0, 6) : found;

  return (
    <Panel className="p-5 sm:p-6">
      <div ref={box} tabIndex={-1} className="scroll-mt-24 outline-none" aria-label={title} role="group">
        <div className="flex items-center justify-between gap-3">
          <h2 className="im-display text-[1.25rem] text-ink">{title}</h2>
          <Button type="button" variant="quiet" size="sm" onClick={onClose}>
            Cancel
          </Button>
        </div>

        <Input
          type="search"
          aria-label="Search exercises"
          placeholder="Search, like bench or glutes"
          autoComplete="off"
          className="mt-4 text-[16px]"
          value={text}
          maxLength={40}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value.trim()) setAll(true);
          }}
          // inside a form, Enter would send the form
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />

        {all ? (
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Body area">
            {AREAS.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={area === a}
                onClick={() => setArea(area === a ? null : a)}
                className={`min-h-11 rounded-full px-4 text-[14px] font-semibold transition-colors ${
                  area === a ? 'bg-mint text-mint-deep' : 'bg-steel text-ink-body'
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-5 text-[13px] font-semibold text-ink-secondary">Closest matches</p>
        )}

        <ul className="mt-2 divide-y divide-hairline">
          {list.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onPick(e)}
                className="flex min-h-14 w-full items-center justify-between gap-3 py-2.5 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-[16px] font-semibold text-ink">{e.name}</span>
                  <span className="block text-[13px] text-ink-secondary">{e.muscleGroups.slice(0, 3).join(', ')}</span>
                </span>
                <span aria-hidden className="shrink-0 text-[20px] text-mint">
                  +
                </span>
              </button>
            </li>
          ))}
        </ul>
        {list.length === 0 && (
          <p className="mt-3 text-[14px] text-ink-secondary">Nothing matches that. Try one word, like row or squat.</p>
        )}

        {!all && (
          <Button type="button" variant="ghost" className="mt-3 w-full" onClick={() => setAll(true)}>
            See all exercises
          </Button>
        )}
      </div>
    </Panel>
  );
}
