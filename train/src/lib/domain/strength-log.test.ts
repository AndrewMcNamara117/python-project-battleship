import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanLogs, describeSet, isNewBest, liftHistory, parseReps, parseWeight, prescribedReps, summariseSets, volumeKg } from './strength-log.ts';
import type { StrengthSession, StrengthSetLog } from './types.ts';

const set = (over: Partial<StrengthSetLog> = {}): StrengthSetLog => ({ exerciseId: 'squat', setIndex: 0, reps: 5, weightKg: 80, rpe: 7, completed: true, ...over });
const session = (date: string, logs: StrengthSetLog[]): StrengthSession => ({
  id: date, athleteId: 'a', scheduledWorkoutId: null, templateId: null, date, status: 'completed', logs, durationMinutes: 40, notes: null, completedAt: null, isOwn: false, name: null, plan: null,
});

describe('reading a set', () => {
  it('takes a comma or a point, and a trailing kg', () => {
    assert.equal(parseWeight('82.5'), 82.5);
    assert.equal(parseWeight(' 82,5 kg'), 82.5);
  });
  it('tells empty from wrong', () => {
    assert.equal(parseWeight(''), null);
    for (const bad of ['heavy', '-5', '1e3', '900']) assert.equal(parseWeight(bad), undefined, bad);
    assert.equal(parseReps(''), null);
    for (const bad of ['8.5', '-1', '999']) assert.equal(parseReps(bad), undefined, bad);
  });
  it('uses a prescription as a count only when it is one', () => {
    assert.equal(prescribedReps('8'), 8);
    assert.equal(prescribedReps('8-10'), null);
    assert.equal(prescribedReps('30s'), null);
  });
});

describe('logs from a browser', () => {
  it('drops malformed rows and repeats, and blanks impossible numbers', () => {
    const out = cleanLogs([set(), set({ reps: 6 }), null, { exerciseId: 4 }, set({ setIndex: -1 }), set({ setIndex: 1, weightKg: 9999, reps: NaN, rpe: 40 })]);
    assert.equal(out.length, 2);
    assert.deepEqual([out[1].weightKg, out[1].reps, out[1].rpe], [null, null, null]);
    assert.deepEqual(cleanLogs('nope'), []);
  });
});

describe('last time and best', () => {
  const sessions = [
    session('2026-12-01', [set({ weightKg: 100, reps: 3 })]),
    session('2026-12-08', [set({ setIndex: 1, weightKg: 85 }), set({ weightKg: 80 }), set({ setIndex: 2, weightKg: 140, completed: false })]),
    session('2026-12-15', [set({ weightKg: 200 })]),
  ];
  const h = liftHistory(sessions, 'squat', '2026-12-15');
  it('last is the latest earlier session, in set order', () => {
    assert.equal(h.last?.date, '2026-12-08');
    assert.deepEqual(h.last?.sets.map((s) => s.weightKg), [80, 85]);
  });
  it('best ignores unfinished sets and the session being played', () => assert.equal(h.best?.weightKg, 100));
  it('a record beats the best by weight, or by reps at the same weight', () => {
    assert.ok(isNewBest(set({ weightKg: 102.5, reps: 1 }), h.best));
    assert.ok(isNewBest(set({ weightKg: 100, reps: 4 }), h.best));
    assert.ok(!isNewBest(set({ weightKg: 100, reps: 3 }), h.best));
    assert.ok(!isNewBest(set({ weightKg: 300 }), null), 'a first set is not a record');
  });
  it('an exercise never done has no history', () => assert.deepEqual(liftHistory(sessions, 'row', '2026-12-15'), { last: null, best: null }));
});

describe('summaries', () => {
  it('counts finished loaded sets only', () => assert.equal(volumeKg([set(), set({ completed: false }), set({ weightKg: null })]), 400));
  it('reads as a lifter would say it', () => {
    assert.equal(describeSet(set({ weightKg: 62.5, reps: 8 })), '62.5 kg × 8');
    assert.equal(describeSet(set({ weightKg: null, reps: 12 })), '12 reps');
    assert.equal(describeSet(set({ weightKg: null, reps: null })), 'done');
  });
  it('says identical sets once', () => {
    assert.equal(summariseSets([set({ weightKg: 60, reps: 8 }), set({ weightKg: 60, reps: 8 })]), '2 × 60 kg × 8');
    assert.equal(summariseSets([set({ weightKg: 60, reps: 8 }), set({ weightKg: 65, reps: 6 })]), '60 kg × 8, 65 kg × 6');
  });
});
