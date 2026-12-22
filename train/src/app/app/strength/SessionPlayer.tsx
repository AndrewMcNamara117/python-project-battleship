'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { saveStrengthProgress } from '@/app/actions/training';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Field, ScaleInput, Textarea } from '@/components/ui/Field';
import { Panel, PanelHeader } from '@/components/ui/Panel';
import { formatDayMonth, formatDuration } from '@/lib/domain/dates';
import type { StrengthExercise, StrengthSetLog, StrengthTemplate } from '@/lib/domain/types';
import { effortLabel } from '@/lib/domain/plain';
import {
  describeSet,
  isNewBest,
  parseReps,
  parseWeight,
  prescribedReps,
  volumeKg,
  type LiftHistory,
} from '@/lib/domain/strength-log';

interface SetKey {
  exerciseId: string;
  setIndex: number;
}

/**
 * STRENGTH SESSION PLAYER — built for runners, not for a gym floor.
 *
 * One exercise on screen at a time, sets ticked as they are done, a rest timer
 * that starts itself, and weight, reps and RPE captured per set, with last
 * time's numbers offered so a repeat set is one tap. Progress saves to the server as
 * sets complete, so closing the app mid-session loses nothing.
 *
 * What makes it a runner's tool rather than a generic tracker: every exercise
 * states what it does for your running before it states how to perform it, load
 * is optional because most of this work is not loaded, and the reserve
 * instruction is always visible — an endurance athlete lifting to failure has
 * misunderstood the session.
 */

/** What this movement does for running. Stated before the cues, not after. */
const MOVEMENT_PURPOSE: Record<string, string> = {
  squat: 'Drive and control through the whole stride.',
  hinge: 'Hamstrings and glutes — the engine behind push-off.',
  lunge: 'Single-leg strength. Running is a series of single-leg landings.',
  push: 'Ankle and foot stiffness. Where free speed lives.',
  pull: 'Posture under fatigue, and the back half of a long run.',
  carry: 'Trunk stability when the legs stop helping.',
  core: 'Keeps the hips level when everything else is tired.',
  plyometric: 'Elastic return — the same effort, more distance.',
  mobility: 'Range you can actually use at pace.',
  rehab: 'Prescribed to keep you on the road.',
};
const draftKey = (k: SetKey) => `${k.exerciseId}:${k.setIndex}`;

export function SessionPlayer({
  template,
  exercises,
  scheduledWorkoutId,
  date,
  initialLogs,
  initialComplete,
  initialNotes,
  initialMinutes,
  history,
}: {
  template: StrengthTemplate;
  exercises: StrengthExercise[];
  scheduledWorkoutId: string | null;
  date: string;
  initialLogs: StrengthSetLog[];
  initialComplete: boolean;
  initialNotes: string | null;
  initialMinutes: number | null;
  /** Last time and best, by exercise. */
  history: Record<string, LiftHistory>;
}) {
  const [index, setIndex] = useState(0);
  const [logs, setLogs] = useState<StrengthSetLog[]>(initialLogs);
  const [complete, setComplete] = useState(initialComplete);
  const [notes, setNotes] = useState(initialNotes ?? '');
  // what is being typed, until it is read into a log
  const [drafts, setDrafts] = useState<Record<string, { weight?: string; reps?: string }>>({});
  const [inputError, setInputError] = useState<string | null>(null);
  const [restLeft, setRestLeft] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [, start] = useTransition();
  const reduced = useReducedMotion();
  // set on the first interaction rather than during render — Date.now() in a
  // render body is impure and would differ between server and client
  const startedAt = useRef<number | null>(null);
  // the time it took, once finished: correcting a weight later must not reset it
  const finishedMinutes = useRef<number | null>(initialMinutes);

  const block = template.blocks[index];
  const exercise = exercises.find((e) => e.id === block?.exerciseId);
  const past = block ? history[block.exerciseId] : undefined;
  const byId = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);

  const totalSets = template.blocks.reduce((a, b) => a + b.sets, 0);
  const doneSets = logs.filter((l) => l.completed).length;

  /* rest timer — ticks down and stops at zero; zero renders as "go" */
  useEffect(() => {
    if (restLeft == null || restLeft <= 0) return;
    const id = setTimeout(() => setRestLeft((t) => (t == null ? null : Math.max(0, t - 1))), 1000);
    return () => clearTimeout(id);
  }, [restLeft]);

  function logAt({ exerciseId, setIndex }: SetKey) {
    return logs.find((l) => l.exerciseId === exerciseId && l.setIndex === setIndex);
  }

  function persist(nextLogs: StrengthSetLog[], done: boolean) {
    start(async () => {
      startedAt.current ??= Date.now();
      const minutes =
        finishedMinutes.current ?? Math.max(1, Math.round((Date.now() - startedAt.current) / 60000));
      if (done) finishedMinutes.current = minutes;
      const result = await saveStrengthProgress(
        scheduledWorkoutId,
        template.id,
        date,
        nextLogs,
        done,
        done ? minutes : null,
        notes || null,
      );
      setStatus(result.message);
    });
  }

  /** What the boxes offer when empty: the set before this one, else the same set last time. */
  function suggested(key: SetKey, prescribed: string) {
    const before = logs
      .filter((l) => l.exerciseId === key.exerciseId && l.completed && l.setIndex < key.setIndex)
      .sort((a, b) => b.setIndex - a.setIndex)[0];
    const lastSets = history[key.exerciseId]?.last?.sets ?? [];
    const last = lastSets.find((l) => l.setIndex === key.setIndex) ?? lastSets.at(-1);
    const from = before ?? last;
    return { weightKg: from?.weightKg ?? null, reps: from?.reps ?? prescribedReps(prescribed) };
  }

  /** The numbers for a set as they stand, or null (with a message) if they cannot be read. */
  function readSet(key: SetKey, prescribed: string, fill: boolean) {
    const draft = drafts[draftKey(key)];
    const entry = logAt(key);
    const weight = draft?.weight === undefined ? undefined : parseWeight(draft.weight);
    const reps = draft?.reps === undefined ? undefined : parseReps(draft.reps);
    if (draft?.weight !== undefined && weight === undefined) {
      setInputError('Enter the weight in kilos, like 60 or 82.5.');
      return null;
    }
    if (draft?.reps !== undefined && reps === undefined) {
      setInputError('Enter reps as a whole number.');
      return null;
    }
    setInputError(null);
    const offer = fill && !entry ? suggested(key, prescribed) : { weightKg: null, reps: null };
    return {
      weightKg: weight !== undefined ? weight : (entry?.weightKg ?? offer.weightKg),
      reps: reps !== undefined ? reps : (entry?.reps ?? offer.reps),
    };
  }

  function toggleSet(key: SetKey, rpe: number | null, prescribed: string) {
    startedAt.current ??= Date.now();
    const values = readSet(key, prescribed, true);
    if (!values) return;
    const existing = logAt(key);
    const next = existing
      ? logs.map((l) =>
          l.exerciseId === key.exerciseId && l.setIndex === key.setIndex
            ? { ...l, ...values, completed: !l.completed, rpe: rpe ?? l.rpe }
            : l,
        )
      : [...logs, { ...key, ...values, rpe, completed: true }];

    setLogs(next);
    persist(next, complete);

    // start the rest clock when a set is ticked on, not off
    const nowComplete = next.find((l) => l.exerciseId === key.exerciseId && l.setIndex === key.setIndex)?.completed;
    if (nowComplete && block?.restSeconds) setRestLeft(block.restSeconds);
  }

  /** Leaving a box on a finished set corrects it. An unfinished set waits for its tick. */
  function commitEdit(key: SetKey, prescribed: string) {
    const entry = logAt(key);
    const values = readSet(key, prescribed, false);
    if (!entry || !values) return;
    if (values.weightKg === entry.weightKg && values.reps === entry.reps) return;
    const next = logs.map((l) =>
      l.exerciseId === key.exerciseId && l.setIndex === key.setIndex ? { ...l, ...values } : l,
    );
    setLogs(next);
    persist(next, complete);
  }

  function finish() {
    setComplete(true);
    persist(logs, true);
  }

  if (!block || !exercise) {
    return (
      <Panel className="p-8">
        <p className="text-[14px] text-ink-secondary">This template has no exercises yet.</p>
      </Panel>
    );
  }

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
      <div className="space-y-5">
        {/* ---- progress ---- */}
        <Panel className="p-6">
          <div className="flex items-baseline justify-between gap-4">
            <PanelHeader label={`${template.name} · ${doneSets} of ${totalSets} sets`} />
            {complete && <Badge tone="green">Complete</Badge>}
          </div>
          {volumeKg(logs) > 0 && (
            <p className="im-mono mt-3 text-[12px] text-ink-secondary">
              {volumeKg(logs).toLocaleString('en-IE')} kg lifted so far
            </p>
          )}
          <div className="mt-4 h-px w-full bg-steel">
            <motion.div
              className="h-px bg-mint"
              initial={false}
              animate={{ width: `${totalSets ? (doneSets / totalSets) * 100 : 0}%` }}
              transition={{ duration: reduced ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
        </Panel>

        {/* ---- current exercise ---- */}
        <AnimatePresence mode="wait">
          <motion.div
            key={block.exerciseId}
            initial={reduced ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -10 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            <Panel edge className="p-7 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <p className="im-micro">
                  Exercise {index + 1} of {template.blocks.length}
                </p>
                <p className="im-micro text-[9px] capitalize">{exercise.category}</p>
              </div>
              <h2 className="im-display im-display-tight mt-3 text-[clamp(1.5rem,3.4vw,2.1rem)] text-ink">
                {exercise.name}
              </h2>
              {MOVEMENT_PURPOSE[exercise.category] && (
                <p className="mt-4 border-l-2 border-steel pl-4 text-[14px] leading-relaxed text-ink-body">
                  {MOVEMENT_PURPOSE[exercise.category]}
                </p>
              )}

              <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-hairline pt-6 sm:grid-cols-4">
                <Metric label="Sets" value={String(block.sets)} />
                <Metric label="Reps" value={block.reps} />
                {block.tempo && <Metric label="Tempo" value={block.tempo} />}
                {block.rpeTarget != null && <Metric label="Effort" value={effortLabel(block.rpeTarget)} />}
                {block.restSeconds != null && <Metric label="Rest" value={`${block.restSeconds}s`} />}
              </dl>

              {/* video slot — labelled honestly rather than embedding a broken frame */}
              <div className="mt-7 flex aspect-video items-center justify-center border border-hairline bg-slate">
                {exercise.videoUrl ? (
                  <iframe
                    src={exercise.videoUrl}
                    title={`${exercise.name} demonstration`}
                    allow="accelerometer; encrypted-media; picture-in-picture"
                    allowFullScreen
                    className="size-full"
                  />
                ) : (
                  <p className="im-micro">Demonstration footage to come</p>
                )}
              </div>

              {exercise.cues.length > 0 && (
                <div className="mt-7 border-t border-hairline pt-6">
                  <p className="im-micro">Coaching cues</p>
                  <ul className="mt-3 space-y-2">
                    {exercise.cues.map((c) => (
                      <li key={c} className="flex gap-3 text-[14px] leading-relaxed text-ink-body">
                        <span aria-hidden className="mt-2.5 block h-px w-4 shrink-0 bg-mint" />
                        {c}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {block.notes && (
                <p className="mt-5 border-l-2 border-mint bg-mint/5 px-5 py-3.5 text-[13px] leading-relaxed text-ink-body">
                  {block.notes}
                </p>
              )}

              <p className="mt-5 text-[12px] leading-relaxed text-ink-tertiary">
                Leave two reps in reserve on every set. This session exists to make the running
                possible — it is not the session to find a maximum in.
              </p>

              {/* ---- sets ---- */}
              <div className="mt-8 border-t border-hairline pt-7">
                <p className="im-micro">Log each set, then tick it</p>
                {past?.last && (
                  <p className="im-mono mt-3 text-[12px] leading-relaxed text-ink-secondary">
                    Last time ({formatDayMonth(past.last.date)}): {past.last.sets.map(describeSet).join(' · ')}
                    {past.best && <span className="block">Best: {describeSet(past.best)}</span>}
                  </p>
                )}
                <ul className="mt-4 space-y-2.5">
                  {Array.from({ length: block.sets }, (_, i) => {
                    const key = { exerciseId: block.exerciseId, setIndex: i };
                    const entry = logAt(key);
                    const done = Boolean(entry?.completed);
                    const draft = drafts[draftKey(key)];
                    const offer = suggested(key, block.reps);
                    const edit = (part: 'weight' | 'reps', value: string) =>
                      setDrafts((d) => ({ ...d, [draftKey(key)]: { ...d[draftKey(key)], [part]: value } }));
                    return (
                      <li
                        key={`${block.exerciseId}-${i}`}
                        className={`rounded-xs border p-3 transition-colors ${
                          done ? 'border-mint bg-mint/10' : 'border-hairline-strong'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[12px] font-bold uppercase tracking-[0.12em] text-ink-body">
                            Set {i + 1}
                          </span>
                          <span className="im-mono text-[11px] text-ink-tertiary">
                            {entry && isNewBest(entry, past?.best ?? null) ? (
                              <span className="font-bold text-mint">New best</span>
                            ) : done ? (
                              `Effort ${entry?.rpe ?? block.rpeTarget ?? '—'}/10`
                            ) : (
                              `Target ${block.reps}`
                            )}
                          </span>
                        </div>
                        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                          <SetInput
                            unit="kg"
                            inputMode="decimal"
                            label={`Set ${i + 1} weight in kilos`}
                            value={draft?.weight ?? entry?.weightKg?.toString() ?? ''}
                            placeholder={offer.weightKg?.toString() ?? '–'}
                            onChange={(v) => edit('weight', v)}
                            onBlur={() => commitEdit(key, block.reps)}
                          />
                          <SetInput
                            unit="reps"
                            inputMode="numeric"
                            label={`Set ${i + 1} reps`}
                            value={draft?.reps ?? entry?.reps?.toString() ?? ''}
                            placeholder={offer.reps?.toString() ?? '–'}
                            onChange={(v) => edit('reps', v)}
                            onBlur={() => commitEdit(key, block.reps)}
                          />
                          <button
                            type="button"
                            aria-pressed={done}
                            aria-label={`Set ${i + 1} done`}
                            onClick={() => toggleSet(key, block.rpeTarget, block.reps)}
                            className={`h-12 w-12 rounded-xs border text-[18px] font-bold transition-colors ${
                              done
                                ? 'border-mint bg-mint text-mint-deep'
                                : 'border-hairline-strong text-ink-secondary hover:border-mint hover:text-mint'
                            }`}
                          >
                            ✓
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {inputError && (
                  <p role="alert" className="mt-3 text-[12px] font-bold text-status-missed">
                    {inputError}
                  </p>
                )}
                <p className="mt-3 text-[11px] leading-relaxed text-ink-tertiary">
                  Grey numbers are a suggestion. Tick to use them, or type your own. Leave the weight empty for
                  bodyweight.
                </p>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-hairline pt-6">
                <Button variant="quiet" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
                  Previous
                </Button>
                {index < template.blocks.length - 1 ? (
                  <Button onClick={() => setIndex((i) => i + 1)}>Next exercise</Button>
                ) : (
                  <Button onClick={finish} disabled={complete}>
                    {complete ? 'Session complete' : 'Finish session'}
                  </Button>
                )}
              </div>

              {status && (
                <p role="status" className="mt-4 text-[12px] font-bold text-mint">
                  {status}
                </p>
              )}
            </Panel>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* ---- side rail ---- */}
      <div className="space-y-5">
        <Panel className="p-6">
          <PanelHeader label="Rest timer" />
          <p
            className={`im-mono mt-5 text-[clamp(2.4rem,6vw,3rem)] font-extrabold leading-none ${
              restLeft === 0 ? 'text-mint' : ''
            }`}
            role="timer"
            aria-live="polite"
          >
            {restLeft == null ? '—' : restLeft === 0 ? 'GO' : formatDuration(restLeft)}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {[60, 90, 120, 180].map((s) => (
              <Button key={s} variant="ghost" size="sm" onClick={() => setRestLeft(s)}>
                {s}s
              </Button>
            ))}
            {restLeft != null && (
              <Button variant="quiet" size="sm" onClick={() => setRestLeft(null)}>
                Stop
              </Button>
            )}
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-ink-tertiary">
            Starts on its own when you tick a set with a prescribed rest.
          </p>
        </Panel>

        <Panel className="p-6">
          <PanelHeader label="How hard was the session?" />
          <div className="mt-5">
            <ScaleInput
              value={logs.at(-1)?.rpe ?? block.rpeTarget ?? 7}
              onChange={(v) => {
                const next = logs.map((l, i) => (i === logs.length - 1 ? { ...l, rpe: v } : l));
                setLogs(next);
              }}
              lowLabel="Easy"
              highLabel="Maximal"
              ariaLabel="Session rate of perceived exertion"
            />
          </div>
        </Panel>

        <Panel className="p-6">
          <PanelHeader label="Notes for your coach" />
          <div className="mt-4">
            <Field label="" >
              {(p) => (
                <Textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Anything that felt off, anything that felt easy."
                  {...p}
                />
              )}
            </Field>
          </div>
        </Panel>

        <Panel className="p-6">
          <PanelHeader label="Session plan" />
          <ol className="mt-4 space-y-2.5">
            {template.blocks.map((b, i) => {
              const ex = byId.get(b.exerciseId);
              const setsDone = logs.filter((l) => l.exerciseId === b.exerciseId && l.completed).length;
              return (
                <li key={b.exerciseId}>
                  <button
                    type="button"
                    onClick={() => setIndex(i)}
                    className={`flex w-full items-center justify-between gap-3 py-1.5 text-left text-[13px] transition-colors ${
                      i === index ? 'text-mint' : 'text-ink-secondary hover:text-ink-body'
                    }`}
                  >
                    <span className="truncate">{ex?.name ?? 'Exercise'}</span>
                    <span className="im-mono shrink-0 text-[11px] text-ink-tertiary">
                      {setsDone}/{b.sets}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </Panel>
      </div>
    </div>
  );
}

/** 16px text on purpose: anything smaller makes iPhones zoom the page on focus. */
function SetInput({
  unit,
  label,
  inputMode,
  value,
  placeholder,
  onChange,
  onBlur,
}: {
  unit: string;
  label: string;
  inputMode: 'decimal' | 'numeric';
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  return (
    <span className="relative block">
      <input
        aria-label={label}
        inputMode={inputMode}
        autoComplete="off"
        maxLength={8}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className="im-mono h-12 w-full rounded-xs border border-hairline-strong bg-slate pl-2.5 pr-8 text-[16px] tracking-normal font-bold text-ink placeholder:text-ink-tertiary focus:border-mint focus:outline-none"
      />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[10px] text-ink-tertiary">
        {unit}
      </span>
    </span>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="im-micro">{label}</dt>
      <dd className="im-mono mt-2 text-[15px] font-extrabold text-ink">{value}</dd>
    </div>
  );
}
