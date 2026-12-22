import { countsForAdherence } from './analytics';
import { startOfWeek } from './dates';
import { currentStreakWeeks, tierFor, totalScore } from './forge-score';
import type { ForgeScoreEvent, ISODate, ScheduledWorkout } from './types';

/**
 * What finishing a session was worth, read back after the save.
 *
 * Everything here is about doing what was planned. Nothing grows by training
 * more than that: no daily streaks to protect, no prize for extra sessions,
 * and a rest day never costs anything.
 */
export interface Reward {
  /** Forge points this save actually added, from the ledger. */
  points: number;
  week: { done: number; planned: number };
  /** This was the last planned session of the week. */
  fullWeek: boolean;
  streakWeeks: number;
  /** The new tier, when these points reached it. */
  tierUp: string | null;
  next: { name: string; date: ISODate } | null;
}

export function rewardFor(input: {
  before: ForgeScoreEvent[];
  after: ForgeScoreEvent[];
  /** From the start of this week far enough ahead to find what is next. */
  schedule: ScheduledWorkout[];
  sessionDate: ISODate;
  today: ISODate;
}): Reward {
  const { before, after, schedule, sessionDate, today } = input;
  const weekStart = startOfWeek(sessionDate);
  const week = schedule.filter((w) => startOfWeek(w.date) === weekStart && countsForAdherence(w));
  const done = week.filter((w) => w.status === 'completed').length;
  const was = tierFor(totalScore(before)).name;
  const now = tierFor(totalScore(after)).name;
  const next = schedule
    .filter((w) => w.type !== 'rest' && w.status === 'scheduled' && w.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot)[0];

  return {
    points: Math.max(0, totalScore(after) - totalScore(before)),
    week: { done, planned: week.length },
    fullWeek: week.length > 1 && done === week.length,
    streakWeeks: currentStreakWeeks(after, today),
    tierUp: now !== was ? now : null,
    next: next ? { name: next.name, date: next.date } : null,
  };
}

/** The one line the finish screen leads with: the rarest true thing. */
export function headline(reward: Reward, newBests = 0): string {
  if (reward.tierUp) return `You’ve reached ${reward.tierUp}`;
  if (reward.fullWeek) return 'That’s the full week done';
  if (newBests === 1) return 'New personal best';
  if (newBests > 1) return `${newBests} new personal bests`;
  return 'Session done';
}
