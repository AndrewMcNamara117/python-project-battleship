import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { headline, rewardFor } from './reward.ts';
import type { ForgeScoreEvent, ScheduledWorkout } from './types.ts';

const event = (date: string, points: number): ForgeScoreEvent =>
  ({ id: `${date}-${points}`, athleteId: 'a', kind: 'run_completed', points, date, label: '', sourceId: null }) as ForgeScoreEvent;
const session = (date: string, status: string, type = 'easy_run'): ScheduledWorkout =>
  ({ id: date + type, date, status, type, name: `${type} ${date}`, slot: 0 }) as unknown as ScheduledWorkout;

// Tuesday 22 December 2026; the week runs 21 to 27
const today = '2026-12-22';

describe('what finishing a session was worth', () => {
  const before = [event('2026-12-15', 740)];
  const schedule = [session('2026-12-21', 'completed'), session(today, 'completed', 'strength'), session('2026-12-24', 'scheduled'), session('2026-12-23', 'rest', 'rest'), session('2026-12-29', 'scheduled')];

  it('reports the points the ledger gained, not a promise', () => {
    assert.equal(rewardFor({ before, after: [...before, event(today, 8)], schedule, sessionDate: today, today }).points, 8);
    assert.equal(rewardFor({ before, after: before, schedule, sessionDate: today, today }).points, 0, 'saving twice earns nothing');
  });
  it('counts this week only, without rest days, and finds what is next', () => {
    const r = rewardFor({ before, after: before, schedule, sessionDate: today, today });
    assert.deepEqual(r.week, { done: 2, planned: 3 });
    assert.equal(r.fullWeek, false);
    assert.equal(r.next?.date, '2026-12-24');
  });
  it('knows the last session of the week, and a new tier', () => {
    const all = schedule.map((s) => (s.date === '2026-12-24' ? { ...s, status: 'completed' as const } : s));
    const r = rewardFor({ before, after: [...before, event(today, 10)], schedule: all, sessionDate: today, today });
    assert.equal(r.fullWeek, true);
    assert.equal(r.tierUp, 'Forge');
    assert.equal(headline(r, 2), 'You’ve reached Forge');
    assert.equal(headline({ ...r, tierUp: null }, 2), 'That’s the full week done');
  });
  it('leads with bests, then just says it is done', () => {
    const r = rewardFor({ before, after: before, schedule, sessionDate: today, today });
    assert.equal(headline(r, 1), 'New personal best');
    assert.equal(headline(r, 3), '3 new personal bests');
    assert.equal(headline(r), 'Session done');
  });
});
