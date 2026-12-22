'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { saveStrengthProgress } from '@/app/actions/training';
import { SessionComplete } from '@/components/forge/SessionComplete';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Field, ScaleInput, Textarea } from '@/components/ui/Field';
import { More } from '@/components/ui/More';
import { Panel } from '@/components/ui/Panel';
import { ExercisePicker } from '@/components/strength/ExercisePicker';
import { formatDuration, formatMinutes } from '@/lib/domain/dates';
import type { SessionPlanItem, StrengthSetLog } from '@/lib/domain/types';
import type { Reward } from '@/lib/domain/reward';
import {
  describeSet,
  summariseSets,
  isNewBest,
  parseReps,
  parseWeight,
  prescribedReps,
  volumeKg,
  type LiftHistory,
} from '@/lib/domain/strength-log';
import {
  logsFor,
  MAX_EXERCISES,
  MAX_SETS,
  planItem,
  similarTo,
  swapItem,
  toEdits,
  type ExerciseOption,
} from '@/lib/domain/workout-plan';

interface SetKey {
  exerciseId: string;
  setIndex: number;
}

/**
 * STRENGTH SESSION PLAYER — built for runners, not for a gym floor.
 *
 * One exercise on screen at a time, sets ticked as they are done, a rest timer
 * that starts itself and leaves when it is done, and weight, reps and RPE captured per set, with last
 * time's numbers offered so a repeat set is one tap. Progress saves to the server as
 * sets complete, so closing the app mid-session loses nothing.
 *
 * The session can bend: swap an exercise when the rack is taken, add one, add
 * a set. What was prescribed is kept alongside, so the coach sees the change.
 *
 * What makes it a runner's tool rather than a generic tracker: every exercise
 * states what it does for your running before it states how to perform it, load
 * is optional because most of this work is not loaded, and the reserve
 * instruction is always visible — an endurance athlete lifting to failure has
 * misunderstood the session.
 */

/** What this movement does for running, by movement pattern. Stated before the cues, not after. */
const MOVEMENT_PURPOSE: Record<string, string> = {
  squat: 'Drive and control through the whole stride.',
  hinge: 'Hamstrings and glutes — the engine behind push-off.',
  lunge: 'Single-leg strength. Running is a series of single-leg landings.',
  calf: 'Ankle and foot stiffness. Where free speed lives.',
  push: 'Upper-body strength, and an arm drive that lasts when you tire.',
  pull: 'Posture under fatigue, and the back half of a long run.',
  carry: 'Trunk stability when the legs stop helping.',
  core: 'Keeps the hips level when everything else is tired.',
  plyometric: 'Elastic return — the same effort, more distance.',
  mobility: 'Range you can actually use at pace.',
  rehab: 'Prescribed to keep you on the road.',
};
const draftKey = (k: SetKey) => `${k.exerciseId}:${k.setIndex}`;

export function SessionPlayer({
  name,
  initialPlan,
  prescribed,
  exercises,
  choices,
  scheduledWorkoutId,
  sessionId,
  initialLogs,
  initialComplete,
  initialNotes,
  initialMinutes,
  history,
}: {
  name: string;
  initialPlan: SessionPlanItem[];
  /** As the coach wrote it, so a swap can be undone. Empty for an own workout. */
  prescribed: SessionPlanItem[];
  /** Everything named in the session or available to it. */
  exercises: ExerciseOption[];
  /** The ones that may be picked. */
  choices: string[];
  /** One or the other: a session on the plan, or the athlete's own. */
  scheduledWorkoutId: string | null;
  sessionId: string | null;
  initialLogs: StrengthSetLog[];
  initialComplete: boolean;
  initialNotes: string | null;
  initialMinutes: number | null;
  /** Last time and best, by exercise. */
  history: Record<string, LiftHistory>;
}) {
  const [index, setIndex] = useState(0);
  const [plan, setPlan] = useState(initialPlan);
  const [picking, setPicking] = useState<'swap' | 'add' | null>(null);
  const [options, setOptions] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  // saves go one at a time, in order: two first saves at once would each
  // find no row and store the session twice
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const [logs, setLogs] = useState<StrengthSetLog[]>(initialLogs);
  const [complete, setComplete] = useState(initialComplete);
  const [notes, setNotes] = useState(initialNotes ?? '');
  // what is being typed, until it is read into a log
  const [drafts, setDrafts] = useState<Record<string, { weight?: string; reps?: string }>>({});
  const [inputError, setInputError] = useState<string | null>(null);
  const [restLeft, setRestLeft] = useState<number | null>(null);
  const [reward, setReward] = useState<Reward | null>(null);
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const reduced = useReducedMotion();
  // set on the first interaction rather than during render — Date.now() in a
  // render body is impure and would differ between server and client
  const startedAt = useRef<number | null>(null);
  // the time it took, once finished: correcting a weight later must not reset it
  const [finishedMinutes, setFinishedMinutes] = useState<number>(initialMinutes ?? 0);

  const block = plan[index];
  const past = block ? history[block.exerciseId] : undefined;
  const byId = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  const exercise = block ? byId.get(block.exerciseId) : undefined;
  const inPlan = new Set(plan.map((b) => b.exerciseId));
  const pickable = choices.flatMap((id) => (inPlan.has(id) ? [] : [byId.get(id)!]));

  const totalSets = plan.reduce((a, b) => a + b.sets, 0);
  const doneSets = logs.filter((l) => l.completed && inPlan.has(l.exerciseId)).length;

  /* rest timer — ticks down and stops at zero; zero renders as "go" */
  useEffect(() => {
    if (restLeft == null || restLeft <= 0) return;
    const id = setTimeout(() => setRestLeft((t) => (t == null ? null : Math.max(0, t - 1))), 1000);
    return () => clearTimeout(id);
  }, [restLeft]);

  function logAt({ exerciseId, setIndex }: SetKey) {
    return logs.find((l) => l.exerciseId === exerciseId && l.setIndex === setIndex);
  }

  function persist(nextLogs: StrengthSetLog[], done: boolean, nextPlan = plan) {
    start(async () => {
      startedAt.current ??= Date.now();
      const minutes =
        finishedMinutes || Math.max(1, Math.round((Date.now() - startedAt.current) / 60000));
      if (done) setFinishedMinutes(minutes);
      const save = saves.current.then(() =>
        saveStrengthProgress({
          scheduledWorkoutId,
          sessionId,
          plan: toEdits(nextPlan),
          logs: nextLogs,
          complete: done,
          durationMinutes: done ? minutes : null,
          notes: notes || null,
        }).catch(() => ({ ok: false, message: 'That did not save. Check your signal and try again.', reward: undefined })),
      );
      saves.current = save;
      const result = await save;
      setStatus(result.message);
      // finished only once it is stored: a refusal must not look like a win
      if (done) {
        setComplete(result.ok);
        if (result.reward) setReward(result.reward);
      }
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
    if (nowComplete) navigator.vibrate?.(15);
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

  /** Change the exercises, and save straight away so the change outlives the page. */
  function changePlan(next: SessionPlanItem[], at = index) {
    const kept = logsFor(next, logs);
    setPlan(next);
    setLogs(kept);
    setIndex(at);
    setPicking(null);
    setOptions(false);
    persist(kept, complete, next);
    top.current?.scrollIntoView({ block: 'start' });
  }

  const started = Boolean(block && logs.some((l) => l.exerciseId === block.exerciseId && l.completed));
  /** The prescribed exercise in this place, whether or not something has been swapped in. */
  const original = block && prescribed.find((p) => p.exerciseId === (block.swappedFrom?.id ?? block.exerciseId));

  function pick(e: ExerciseOption) {
    if (!block) return;
    if (picking === 'add') {
      changePlan([...plan.slice(0, index + 1), planItem(e), ...plan.slice(index + 1)], index + 1);
      return;
    }
    // an exercise of their own is simply a different one; a prescribed one remembers what it was
    const next = original ? { ...swapItem(original, e), sets: block.sets } : planItem(e, { sets: block.sets });
    changePlan(plan.map((b, i) => (i === index ? next : b)));
  }

  const setCount = (sets: number) => changePlan(plan.map((b, i) => (i === index ? { ...b, sets } : b)));

  function finish() {
    if (!logs.some((l) => l.completed)) {
      setStatus('Tick at least one set first.');
      return;
    }
    setRestLeft(null);
    persist(logs, true);
  }

  /** The best new set of each movement that beat its history, in words. */
  const newBests = plan.flatMap((b) => {
    const best = history[b.exerciseId]?.best ?? null;
    const beat = logs.filter((l) => l.exerciseId === b.exerciseId && isNewBest(l, best));
    if (!beat.length) return [];
    const top = beat.reduce((a, l) => (isNewBest(l, a) ? l : a));
    return [{ name: b.name, value: describeSet(top) }];
  });

  if (!block) return null;

  const last = index === plan.length - 1;
  const purpose = exercise && (MOVEMENT_PURPOSE[exercise.movementPattern ?? ''] ?? MOVEMENT_PURPOSE[exercise.category]);
  // only what was added can be taken away again: the coach's sets stay
  const spareSet =
    block.sets > (block.prescribedSets ?? 1) &&
    !logs.some((l) => l.exerciseId === block.exerciseId && l.setIndex === block.sets - 1 && l.completed);
  const prescription = [
    `${block.sets} ${block.sets === 1 ? 'set' : 'sets'} of ${block.reps}`,
    block.tempo ? `tempo ${block.tempo}` : null,
    block.rpeTarget != null ? `effort ${block.rpeTarget}/10` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  /** The mark to beat at set i: history, or an earlier set today that already beat it. */
  const bestBefore = (i: number) =>
    logs
      .filter((l) => l.exerciseId === block.exerciseId && l.setIndex < i)
      .reduce((top, l) => (isNewBest(l, top) ? l : top), past?.best ?? null);
  const volume = volumeKg(logs);
  const exerciseDone =
    logs.filter((l) => l.exerciseId === block.exerciseId && l.completed).length >= block.sets;

  const removable = !started && block.prescribedSets == null && plan.length > 1;

  return (
    // room for the rest timer, so it never sits on the buttons
    <div ref={top} className={`mx-auto max-w-[640px] scroll-mt-20 space-y-4 ${restLeft != null ? 'pb-20' : ''}`}>
      {reward && (
        <SessionComplete
          session={name}
          reward={reward}
          newBests={newBests}
          stats={[
            { label: 'sets', value: doneSets < totalSets ? `${doneSets}/${totalSets}` : String(doneSets) },
            ...(volume > 0 ? [{ label: 'kg lifted', value: volume.toLocaleString('en-IE') }] : []),
            ...(finishedMinutes > 1 ? [{ label: 'time', value: formatMinutes(finishedMinutes) }] : []),
          ]}
          onClose={() => {
            setReward(null);
            router.push('/app/today');
          }}
        />
      )}

      {/* ---- how far through ---- */}
      <div>
        <div className="flex items-baseline justify-between gap-4 text-[14px] text-ink-secondary">
          <p>
            {doneSets} of {totalSets} sets
          </p>
          {complete ? (
            <Badge tone="green">Complete</Badge>
          ) : (
            volume > 0 && <p className="im-mono">{volume.toLocaleString('en-IE')} kg lifted</p>
          )}
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate">
          <motion.div
            className="h-full rounded-full bg-mint"
            initial={false}
            animate={{ width: `${totalSets ? (doneSets / totalSets) * 100 : 0}%` }}
            transition={{ duration: reduced ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      </div>

      {picking && (
        <ExercisePicker
          title={picking === 'swap' ? `Swap ${block.name}` : 'Add an exercise'}
          options={pickable}
          suggested={picking === 'swap' && exercise ? similarTo(exercise, pickable) : undefined}
          onPick={pick}
          onClose={() => setPicking(null)}
        />
      )}

      {/* ---- current exercise ---- */}
      {!picking && <AnimatePresence mode="wait">
        <motion.div
          key={block.exerciseId}
          initial={reduced ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? undefined : { opacity: 0, y: -10 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        >
          <Panel className="p-5 sm:p-8">
            <h2 className="im-display text-[1.5rem] text-ink">{block.name}</h2>
            {block.swappedFrom && (
              <p className="mt-1 text-[14px] text-ink-secondary">
                Instead of {block.swappedFrom.name}
                {!started && original && (
                  <button
                    type="button"
                    onClick={() => changePlan(plan.map((b, i) => (i === index ? { ...original, sets: Math.max(original.sets, b.sets) } : b)))}
                    className="-my-3 ml-1 min-h-11 px-2 font-semibold text-mint"
                  >
                    Undo
                  </button>
                )}
              </p>
            )}
            {!block.swappedFrom && block.prescribedSets == null && prescribed.length > 0 && (
              <p className="mt-1 text-[14px] text-ink-secondary">Added by you</p>
            )}
            <p className="mt-1.5 text-[16px] text-ink-body">{prescription}</p>
            {block.notes && <p className="mt-1 text-[14px] leading-relaxed text-ink-secondary">{block.notes}</p>}

            {/* ---- the sets: one line each ---- */}
            <div className={`mt-5 ${SET_ROW} text-[13px] text-ink-secondary`} aria-hidden>
              <span>Set</span>
              <span className="text-center">Kg</span>
              <span className="text-center">Reps</span>
              <span />
            </div>
            <ul className="mt-2 space-y-2">
              {Array.from({ length: block.sets }, (_, i) => {
                const key = { exerciseId: block.exerciseId, setIndex: i };
                const entry = logAt(key);
                const done = Boolean(entry?.completed);
                const draft = drafts[draftKey(key)];
                const offer = suggested(key, block.reps);
                const edit = (part: 'weight' | 'reps', value: string) =>
                  setDrafts((d) => ({ ...d, [draftKey(key)]: { ...d[draftKey(key)], [part]: value } }));
                return (
                  <li key={`${block.exerciseId}-${i}`}>
                    <div className={SET_ROW}>
                      <span className={`text-[16px] font-semibold ${done ? 'text-mint' : 'text-ink-body'}`}>
                        {i + 1}
                      </span>
                      <SetInput
                        inputMode="decimal"
                        label={`Set ${i + 1} weight in kilos`}
                        value={draft?.weight ?? entry?.weightKg?.toString() ?? ''}
                        placeholder={offer.weightKg?.toString() ?? '–'}
                        onChange={(v) => edit('weight', v)}
                        onBlur={() => commitEdit(key, block.reps)}
                      />
                      <SetInput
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
                        className={`h-12 w-12 rounded-xs text-[18px] font-bold transition-colors ${
                          done ? 'im-pop bg-mint text-mint-deep' : 'bg-steel text-ink-secondary hover:text-mint'
                        }`}
                      >
                        ✓
                      </button>
                    </div>
                    {entry && past?.best && isNewBest(entry, bestBefore(i)) && (
                      <p className="im-pop mt-1 origin-left pl-12 text-[14px] font-bold text-mint">New best</p>
                    )}
                  </li>
                );
              })}
            </ul>

            {inputError && (
              <p role="alert" className="mt-3 text-[14px] font-semibold text-status-missed">
                {inputError}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {block.sets < MAX_SETS && (
                <SmallAction onClick={() => setCount(block.sets + 1)}>Add a set</SmallAction>
              )}
              {/* once a set is done it happened: from there it is an extra exercise, not a swap */}
              {!started && <SmallAction onClick={() => setPicking('swap')}>Swap exercise</SmallAction>}
              {(spareSet || removable) && !options && (
                <SmallAction label="More options" onClick={() => setOptions(true)}>
                  ⋯
                </SmallAction>
              )}
              {options && spareSet && <SmallAction onClick={() => setCount(block.sets - 1)}>Remove a set</SmallAction>}
              {options && removable && (
                <SmallAction onClick={() => changePlan(plan.filter((_, i) => i !== index), Math.max(0, index - 1))}>
                  Remove exercise
                </SmallAction>
              )}
            </div>
            {past?.last && (
              <p className="mt-4 text-[14px] leading-relaxed text-ink-secondary">
                Last time: {summariseSets(past.last.sets)}
                {past.best && ` · Best: ${describeSet(past.best)}`}
              </p>
            )}

            <More label="How to do it" className="mt-3 border-t border-hairline">
              <div className="space-y-4 pb-2 text-[15px] leading-relaxed text-ink-body">
                {purpose && <p>{purpose}</p>}
                {exercise && exercise.cues.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 marker:text-ink-tertiary">
                    {exercise.cues.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                )}
                {exercise?.videoUrl && (
                  <iframe
                    src={exercise.videoUrl}
                    title={`${block.name} demonstration`}
                    allow="accelerometer; encrypted-media; picture-in-picture"
                    allowFullScreen
                    className="aspect-video w-full rounded-xs"
                  />
                )}
                <p className="text-ink-secondary">
                  Finish each set feeling you had two reps left. Leave the weight empty for bodyweight.
                </p>
              </div>
            </More>
          </Panel>
        </motion.div>
      </AnimatePresence>}

      {/* ---- asked once, at the end, when there is an answer ---- */}
      {last && !picking && (
        <Panel className="space-y-5 p-5 sm:p-8">
          <div>
            <p className="im-micro">How hard was the session?</p>
            <div className="mt-3">
              <ScaleInput
                value={logs.at(-1)?.rpe ?? block.rpeTarget ?? 7}
                onChange={(v) => setLogs(logs.map((l, i) => (i === logs.length - 1 ? { ...l, rpe: v } : l)))}
                lowLabel="Easy"
                highLabel="Maximal"
                ariaLabel="Session rate of perceived exertion"
              />
            </div>
          </div>
          <Field label="Note for your coach">
            {(p) => (
              <Textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Anything that felt off, or easy."
                {...p}
              />
            )}
          </Field>
        </Panel>
      )}

      {!picking && <div className="flex gap-3">
        {index > 0 && (
          <Button variant="ghost" size="lg" onClick={() => setIndex((i) => i - 1)}>
            Back
          </Button>
        )}
        {last ? (
          <Button size="lg" className="flex-1" onClick={finish} disabled={complete}>
            {complete ? 'Session complete' : saving ? 'Saving…' : 'Finish session'}
          </Button>
        ) : (
          <Button size="lg" className="flex-1" onClick={() => setIndex((i) => i + 1)}>
            {exerciseDone ? '✓ Done. Next exercise' : 'Next exercise'}
          </Button>
        )}
      </div>}
      <p role="status" className="min-h-5 text-center text-[13px] text-ink-secondary">
        {status}
      </p>

      <Panel className="px-5 py-1.5">
        <More label={`All exercises (${index + 1} of ${plan.length})`}>
          <ol className="pb-2">
            {plan.map((b, i) => {
              const setsDone = logs.filter((l) => l.exerciseId === b.exerciseId && l.completed).length;
              return (
                <li key={b.exerciseId}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicking(null);
                      setIndex(i);
                    }}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 text-left text-[15px] transition-colors ${
                      i === index ? 'font-semibold text-ink' : 'text-ink-secondary hover:text-ink-body'
                    }`}
                  >
                    <span className="truncate">{b.name}</span>
                    <span className={`im-mono shrink-0 ${setsDone >= b.sets ? 'text-mint' : ''}`}>
                      {setsDone >= b.sets ? '✓' : `${setsDone}/${b.sets}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {plan.length < MAX_EXERCISES && (
            <SmallAction
              className="mb-3"
              onClick={() => {
                setPicking('add');
                top.current?.scrollIntoView({ block: 'start' });
              }}
            >
              Add an exercise
            </SmallAction>
          )}
        </More>
      </Panel>

      {/* ---- rest: only while resting, above the bottom bar ---- */}
      {restLeft != null && (
        <div className="fixed inset-x-4 bottom-[84px] z-50 mx-auto flex max-w-[480px] items-center justify-between gap-3 rounded-md bg-steel px-5 py-2.5 shadow-lg lg:bottom-6">
          <p role="timer" className="text-[15px] text-ink-body">
            {restLeft === 0 ? 'Rest over' : 'Rest'}{' '}
            <span className="im-mono ml-1 text-[20px] font-bold text-ink">
              {restLeft === 0 ? '' : formatDuration(restLeft)}
            </span>
          </p>
          <div className="flex gap-1">
            {restLeft > 0 && (
              <Button variant="quiet" size="sm" onClick={() => setRestLeft((t) => (t ?? 0) + 30)}>
                +30s
              </Button>
            )}
            <Button variant="quiet" size="sm" onClick={() => setRestLeft(null)}>
              {restLeft === 0 ? 'Close' : 'Skip'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SmallAction({
  onClick,
  children,
  className,
  label,
}: {
  onClick: () => void;
  children: string;
  className?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`min-h-11 rounded-full bg-steel px-4 text-[14px] font-semibold text-ink-body transition-colors hover:text-mint ${className ?? ''}`}
    >
      {children}
    </button>
  );
}

const SET_ROW = 'grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_3rem] items-center gap-2.5';

/** 16px text on purpose: anything smaller makes iPhones zoom the page on focus. */
function SetInput({
  label,
  inputMode,
  value,
  placeholder,
  onChange,
  onBlur,
}: {
  label: string;
  inputMode: 'decimal' | 'numeric';
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  return (
    <input
      aria-label={label}
      inputMode={inputMode}
      autoComplete="off"
      maxLength={8}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      className="im-mono h-12 w-full rounded-xs border border-transparent bg-slate px-2 text-center text-[17px] font-semibold text-ink placeholder:text-ink-tertiary focus:border-mint focus:outline-none"
    />
  );
}
