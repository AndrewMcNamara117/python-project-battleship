import type { StrengthExercise } from './library';
import type { SessionComponent } from './programme';
import type { SessionPlanItem, StrengthSetLog, UUID } from './types';

/**
 * What a gym session is made of, and what an athlete changed about it.
 *
 * The browser sends only choices: which exercise, how many sets, what it
 * stands in for. The names, the prescription and what counts as a change are
 * worked out here from what is stored, so the coach reads what happened rather
 * than what a page claimed.
 */

export const MAX_EXERCISES = 20;
export const MAX_SETS = 10;
export const DEFAULT_REPS = '8';
const DEFAULT_SETS = 3;
const DEFAULT_REST = 90;
const MAX_REST = 600;

/** One line of a session as the browser sends it. */
export interface PlanEdit {
  exerciseId: UUID;
  /** The prescribed exercise this one stands in for. */
  replaces?: UUID | null;
  sets: number;
  reps?: string;
  restSeconds?: number | null;
}

/** What a list of exercises needs to know to offer one. */
export type ExerciseOption = Pick<
  StrengthExercise,
  | 'id' | 'name' | 'category' | 'movementPattern' | 'muscleGroups' | 'cues' | 'equipment' | 'videoUrl'
  | 'defaultSets' | 'defaultReps' | 'defaultRestSeconds'
>;

export function toOption(e: StrengthExercise): ExerciseOption {
  const { id, name, category, movementPattern, muscleGroups, cues, equipment, videoUrl, defaultSets, defaultReps, defaultRestSeconds } = e;
  return { id, name, category, movementPattern, muscleGroups, cues, equipment, videoUrl, defaultSets, defaultReps, defaultRestSeconds };
}

export const setsOf = (n: unknown): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(MAX_SETS, Math.max(1, Math.round(n))) : DEFAULT_SETS;

const repsOf = (r: unknown, fallback: string | null | undefined): string =>
  (typeof r === 'string' && r.trim().slice(0, 40)) || fallback || DEFAULT_REPS;

const restOf = (r: unknown, fallback: number | null | undefined): number | null =>
  r === null ? null
    : typeof r === 'number' && Number.isFinite(r) && r >= 0 ? Math.min(MAX_REST, Math.round(r))
      : (fallback ?? DEFAULT_REST);

/** The session as the coach wrote it. */
export function prescribedPlan(components: SessionComponent[], nameOf: (id: UUID) => string | undefined): SessionPlanItem[] {
  return components
    .filter((c) => c.kind === 'exercise' && c.strengthExerciseId)
    .map((c) => {
      const id = c.strengthExerciseId as UUID;
      const sets = c.sets ?? DEFAULT_SETS;
      return {
        exerciseId: id,
        name: nameOf(id) ?? c.label ?? 'Exercise',
        sets,
        reps: c.reps ?? DEFAULT_REPS,
        restSeconds: c.restSeconds,
        rpeTarget: c.rpeTarget,
        tempo: c.tempo,
        notes: c.notes,
        prescribedSets: sets,
        swappedFrom: null,
      };
    });
}

/** An exercise as it starts out when somebody picks it. */
export function planItem(e: ExerciseOption, edit: Partial<PlanEdit> = {}): SessionPlanItem {
  return {
    exerciseId: e.id,
    name: e.name,
    sets: setsOf(edit.sets ?? e.defaultSets),
    reps: repsOf(edit.reps, e.defaultReps),
    restSeconds: restOf(edit.restSeconds, e.defaultRestSeconds),
    rpeTarget: null,
    tempo: null,
    notes: null,
    prescribedSets: null,
    swappedFrom: null,
  };
}

/** A swap keeps the coach's sets, reps and rest; the tempo and notes were for the other exercise. */
export function swapItem(original: SessionPlanItem, e: ExerciseOption): SessionPlanItem {
  return {
    ...original,
    exerciseId: e.id,
    name: e.name,
    tempo: null,
    notes: null,
    swappedFrom: { id: original.exerciseId, name: original.name },
  };
}

/** The edits a browser sent, keeping only what is well formed and each exercise once. */
export function readEdits(raw: unknown): PlanEdit[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PlanEdit[] = [];
  for (const e of raw) {
    if (!e || typeof e.exerciseId !== 'string' || !e.exerciseId || e.exerciseId.length > 80 || seen.has(e.exerciseId)) continue;
    seen.add(e.exerciseId);
    out.push({
      exerciseId: e.exerciseId,
      replaces: typeof e.replaces === 'string' ? e.replaces : null,
      sets: setsOf(e.sets),
      reps: typeof e.reps === 'string' ? e.reps : undefined,
      restSeconds: e.restSeconds === null || typeof e.restSeconds === 'number' ? e.restSeconds : undefined,
    });
    if (out.length === MAX_EXERCISES) break;
  }
  return out;
}

export function toEdits(plan: SessionPlanItem[]): PlanEdit[] {
  return plan.map((p) => ({
    exerciseId: p.exerciseId,
    replaces: p.swappedFrom?.id ?? null,
    sets: p.sets,
    reps: p.reps,
    restSeconds: p.restSeconds,
  }));
}

/**
 * A prescribed session with an athlete's choices applied, or null when it is
 * being done as written.
 *
 * Nothing prescribed can be dropped this way: an exercise that was neither
 * kept nor swapped is put back, and simply shows as not done. Fewer sets than
 * prescribed works the same way — leaving a set unticked says that already.
 */
export function applyEdits(
  prescribed: SessionPlanItem[],
  edits: PlanEdit[],
  find: (id: UUID) => ExerciseOption | undefined,
): SessionPlanItem[] | null {
  const byId = new Map(prescribed.map((p) => [p.exerciseId, p]));
  const covered = new Set<UUID>();
  const plan: SessionPlanItem[] = [];

  for (const e of edits) {
    const kept = byId.get(e.exerciseId);
    if (kept) {
      covered.add(kept.exerciseId);
      plan.push({ ...kept, sets: Math.max(kept.sets, e.sets) });
      continue;
    }
    const option = find(e.exerciseId);
    if (!option) continue;
    const original = e.replaces ? byId.get(e.replaces) : undefined;
    if (original && !covered.has(original.exerciseId)) {
      covered.add(original.exerciseId);
      plan.push({ ...swapItem(original, option), sets: Math.max(original.sets, e.sets) });
    } else {
      plan.push(planItem(option, e));
    }
  }
  for (const p of prescribed) if (!covered.has(p.exerciseId)) plan.push(p);

  return changesIn(plan).length ? plan : null;
}

/** Whether a saved plan still belongs to this prescription, or the coach has since given a different session. */
export function planFits(plan: SessionPlanItem[], prescribed: SessionPlanItem[]): boolean {
  const from = plan.filter((p) => p.prescribedSets != null).map((p) => p.swappedFrom?.id ?? p.exerciseId);
  return from.length === prescribed.length && prescribed.every((p) => from.includes(p.exerciseId));
}

/** What an athlete changed, in words a coach can read. */
export function changesIn(plan: SessionPlanItem[]): string[] {
  return plan.flatMap((p) => {
    if (p.prescribedSets == null) return [`Added ${p.name}`];
    const out: string[] = [];
    if (p.swappedFrom) out.push(`Swapped ${p.swappedFrom.name} for ${p.name}`);
    const extra = p.sets - p.prescribedSets;
    if (extra > 0) out.push(`${extra} extra ${extra === 1 ? 'set' : 'sets'} of ${p.name}`);
    return out;
  });
}

/** Exercises that could stand in for one: the same kind of movement first, then the same muscles. */
export function similarTo<T extends ExerciseOption>(e: ExerciseOption, all: T[], exclude: Set<UUID> = new Set()): T[] {
  const muscles = new Set(e.muscleGroups);
  return all
    .filter((x) => x.id !== e.id && !exclude.has(x.id))
    .map((x) => ({
      x,
      score:
        (x.movementPattern && x.movementPattern === e.movementPattern ? 3 : 0) +
        2 * x.muscleGroups.filter((m) => muscles.has(m)).length +
        // the first muscle listed is the one the exercise is for
        (x.muscleGroups[0] && x.muscleGroups[0] === e.muscleGroups[0] ? 2 : 0),
    }))
    .filter((s) => s.score >= 3)
    .sort((a, b) => b.score - a.score || a.x.name.localeCompare(b.x.name))
    .map((s) => s.x);
}

/** Every word typed has to appear somewhere in the name, the muscles or the kit. */
export function searchExercises<T extends ExerciseOption>(all: T[], text: string): T[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  return all.filter((e) => {
    const hay = [e.name, ...e.muscleGroups, ...e.equipment, e.movementPattern ?? ''].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Sets that belong to a session's exercises; a swapped-out exercise takes its unticked ones with it. */
export function logsFor(plan: SessionPlanItem[], logs: StrengthSetLog[]): StrengthSetLog[] {
  const ids = new Set(plan.map((p) => p.exerciseId));
  return logs.filter((l) => l.completed || ids.has(l.exerciseId));
}

/** A rough length, for a session nobody has timed: working time plus rest. */
export function estimateMinutes(items: { sets: number; restSeconds: number | null }[]): number {
  const seconds = items.reduce((a, i) => a + i.sets * (40 + (i.restSeconds ?? 60)), 0);
  return Math.max(10, Math.round(seconds / 300) * 5);
}
