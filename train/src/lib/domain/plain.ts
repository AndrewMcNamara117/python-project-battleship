import { zoneBounds } from '@/lib/activity/analyse';
import type { LoadSummary } from './load';

/**
 * Plain words for the numbers. A coach writes "Zone 2, RPE 4"; a runner on
 * their first block needs to know that means an easy run they could talk
 * through. Every athlete-facing number with a sports-science name gets its
 * meaning beside it, from here, so the wording is the same on every page.
 */

const ZONE_FEEL: Record<number, string> = {
  1: 'very easy, recovery',
  2: 'easy, chatty pace',
  3: 'steady, short sentences',
  4: 'hard, a few words at a time',
  5: 'flat out, no talking',
};

export function zoneFeel(zone: number): string {
  return ZONE_FEEL[zone] ?? '';
}

/** "128–145 bpm", from a measured max; null without one, never estimated from age. */
export function zoneBpm(zone: number, maxHr: number | null | undefined): string | null {
  if (!maxHr) return null;
  const band = zoneBounds(maxHr).find((b) => b.zone === zone);
  if (!band) return null;
  return band.toBpm == null ? `${band.fromBpm}+ bpm` : `${band.fromBpm}–${band.toBpm - 1} bpm`;
}

/** "Zone 2 · easy, chatty pace · 128–145 bpm" */
export function zoneLabel(zone: number, maxHr?: number | null): string {
  return [`Zone ${zone}`, zoneFeel(zone), zoneBpm(zone, maxHr)].filter(Boolean).join(' · ');
}

/** RPE, the 1–10 "how hard did it feel" scale, in words. */
export function effortFeel(rpe: number): string {
  if (rpe <= 2) return 'very easy';
  if (rpe <= 4) return 'easy';
  if (rpe <= 6) return 'moderate';
  if (rpe <= 8) return 'hard';
  return 'very hard';
}

/** "4/10 · easy" */
export function effortLabel(rpe: number): string {
  return `${rpe}/10 · ${effortFeel(rpe)}`;
}

/**
 * Training load as one sentence, for the athlete. The four figures behind it
 * (fitness, fatigue, form, ratio) stay available, but are not the headline.
 */
export function loadSentence(load: Pick<LoadSummary, 'trend' | 'form' | 'ratio'>): string {
  switch (load.trend) {
    case 'building_fast':
      return 'You have done a lot more than usual lately. Worth an easy day, and a word with your coach if anything aches.';
    case 'building':
      return 'You are doing more than usual. Fine for a planned build — keep the easy days easy.';
    case 'easing':
      return 'You are doing less than usual. Fine for a recovery week or a taper; otherwise, fitness fades slowly.';
    case 'steady':
      return load.form < 0
        ? 'Steady training, and you are carrying some tiredness from it — normal mid-block.'
        : 'Steady training, and you are fresher than usual.';
    default:
      return 'A few more weeks of logged sessions and this will say how your training is trending.';
  }
}

/** What each load figure means, in a line. */
export const LOAD_TERMS: Record<'fitness' | 'fatigue' | 'form' | 'ratio', string> = {
  fitness: 'Your training over the last six weeks. Rises slowly as you stay consistent.',
  fatigue: 'Your training over the last week. Rises fast after a big week, falls fast with rest.',
  form: 'Fitness minus fatigue. Below zero: tired from recent work. Above: fresh.',
  ratio: 'This week against your usual. Around 0.8–1.3 is a steady build; much higher is a jump.',
};
