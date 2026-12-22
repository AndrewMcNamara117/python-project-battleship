import type { ISODate, StrengthSession, StrengthSetLog, UUID } from './types';

/**
 * What was actually lifted: reading it in, comparing it with last time.
 *
 * Load is always optional. Plenty of this work is bodyweight, and a set with
 * no weight is a finished set, not an incomplete one.
 */

export const MAX_WEIGHT_KG = 500;
export const MAX_REPS = 200;
const MAX_SETS = 300;

/** "82.5", "82,5" or "82.5 kg". null when empty, undefined when it is not a weight. */
export function parseWeight(text: string): number | null | undefined {
  const t = text.trim().toLowerCase().replace(/\s*kg$/, '').replace(',', '.');
  if (!t) return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Math.round(Number(t) * 100) / 100;
  return n <= MAX_WEIGHT_KG ? n : undefined;
}

/** Whole reps. null when empty, undefined when it is not a count. */
export function parseReps(text: string): number | null | undefined {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n <= MAX_REPS ? n : undefined;
}

/** The prescription as a count, only when it is one: "8" is, "8-10" and "30s" are not. */
export function prescribedReps(reps: string): number | null {
  return parseReps(reps) ?? null;
}

const within = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null;

/** The logs arrive from a browser. Keep what is well formed, drop the rest. */
export function cleanLogs(raw: unknown): StrengthSetLog[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: StrengthSetLog[] = [];
  for (const l of raw.slice(0, MAX_SETS)) {
    if (!l || typeof l.exerciseId !== 'string' || l.exerciseId.length > 80) continue;
    if (!Number.isInteger(l.setIndex) || l.setIndex < 0 || l.setIndex > 50) continue;
    const key = `${l.exerciseId}:${l.setIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const reps = within(l.reps, MAX_REPS);
    const rpe = within(l.rpe, 10);
    out.push({
      exerciseId: l.exerciseId,
      setIndex: l.setIndex,
      reps: reps == null ? null : Math.round(reps),
      weightKg: within(l.weightKg, MAX_WEIGHT_KG),
      rpe: rpe != null && rpe >= 1 ? rpe : null,
      completed: l.completed === true,
    });
  }
  return out;
}

export interface LiftHistory {
  /** The most recent earlier session with this exercise in it. */
  last: { date: ISODate; sets: StrengthSetLog[] } | null;
  /** Heaviest set before this session; more reps breaks a tie. */
  best: StrengthSetLog | null;
}

const heavier = (a: StrengthSetLog, b: StrengthSetLog) =>
  (a.weightKg ?? 0) - (b.weightKg ?? 0) || (a.reps ?? 0) - (b.reps ?? 0);

/** An exercise's past, from sessions dated before the one being played. */
export function liftHistory(sessions: StrengthSession[], exerciseId: UUID, before: ISODate): LiftHistory {
  const past = sessions
    .filter((s) => s.date < before)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((s) => ({
      date: s.date,
      sets: s.logs
        .filter((l) => l.exerciseId === exerciseId && l.completed)
        .sort((a, b) => a.setIndex - b.setIndex),
    }))
    .filter((s) => s.sets.length);
  const loaded = past.flatMap((s) => s.sets).filter((l) => (l.weightKg ?? 0) > 0);
  return {
    last: past[0] ?? null,
    best: loaded.length ? loaded.reduce((a, b) => (heavier(b, a) > 0 ? b : a)) : null,
  };
}

/** Only against a real earlier lift: a first ever set is a start, not a record. */
export function isNewBest(log: StrengthSetLog, best: StrengthSetLog | null): boolean {
  return Boolean(best && log.completed && (log.weightKg ?? 0) > 0 && heavier(log, best) > 0);
}

/** Kilos moved: weight times reps over finished sets. */
export function volumeKg(logs: StrengthSetLog[]): number {
  return Math.round(logs.filter((l) => l.completed).reduce((a, l) => a + (l.weightKg ?? 0) * (l.reps ?? 0), 0));
}

/** "60 kg × 8", "12 reps", "60 kg", or "done" when nothing was entered. */
export function describeSet(l: Pick<StrengthSetLog, 'weightKg' | 'reps'>): string {
  const w = l.weightKg ? `${l.weightKg} kg` : null;
  if (w && l.reps != null) return `${w} × ${l.reps}`;
  return w ?? (l.reps != null ? `${l.reps} reps` : 'done');
}

/** "3 × 60 kg × 8" when every set was the same, else each set in turn. */
export function summariseSets(sets: Pick<StrengthSetLog, 'weightKg' | 'reps'>[]): string {
  const said = sets.map(describeSet);
  if (said.length > 1 && said.every((x) => x === said[0])) return said[0] === 'done' ? `${said.length} sets` : `${said.length} × ${said[0]}`;
  return said.join(', ');
}
