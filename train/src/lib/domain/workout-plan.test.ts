import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SessionPlanItem } from './types';
import {
  applyEdits, changesIn, estimateMinutes, planItem, planFits, readEdits, searchExercises, similarTo, swapItem, toEdits,
  type ExerciseOption,
} from './workout-plan.ts';

const ex = (id: string, over: Partial<ExerciseOption> = {}): ExerciseOption => ({
  id, name: id.toUpperCase(), category: 'foundation', movementPattern: null, muscleGroups: [], cues: [], equipment: [],
  videoUrl: null, defaultSets: null, defaultReps: null, defaultRestSeconds: null, ...over,
});
const written = (id: string, over: Partial<SessionPlanItem> = {}): SessionPlanItem => ({
  ...planItem(ex(id)), prescribedSets: 3, tempo: '3-1-1', notes: 'Slow', rpeTarget: 7, ...over,
});
const library = ['a', 'b', 'c', 'd'].map((id) => ex(id));
const find = (id: string) => library.find((e) => e.id === id);
const coachs = [written('a'), written('b')];

describe('changing a prescribed session', () => {
  it('is null when it is done as written', () => {
    assert.equal(applyEdits(coachs, toEdits(coachs), find), null);
  });

  it('keeps the prescription on a swap, but not the notes for the other exercise', () => {
    const plan = applyEdits(coachs, [{ exerciseId: 'c', replaces: 'a', sets: 3 }, { exerciseId: 'b', sets: 3 }], find)!;
    assert.deepEqual(plan.map((p) => p.exerciseId), ['c', 'b']);
    assert.equal(plan[0].rpeTarget, 7);
    assert.equal(plan[0].notes, null);
    assert.deepEqual(changesIn(plan), ['Swapped A for C']);
  });

  it('counts extra sets and added exercises', () => {
    const plan = applyEdits(coachs, [{ exerciseId: 'a', sets: 5 }, { exerciseId: 'b', sets: 3 }, { exerciseId: 'd', sets: 2 }], find)!;
    assert.deepEqual(changesIn(plan), ['2 extra sets of A', 'Added D']);
  });

  it('puts back anything prescribed that went missing, and never lowers its sets', () => {
    const plan = applyEdits(coachs, [{ exerciseId: 'd', sets: 2 }, { exerciseId: 'a', sets: 1 }], find)!;
    assert.deepEqual(plan.map((p) => [p.exerciseId, p.sets]), [['d', 2], ['a', 3], ['b', 3]]);
  });

  it('ignores an exercise the athlete cannot see', () => {
    assert.equal(applyEdits(coachs, [...toEdits(coachs), { exerciseId: 'secret', sets: 3 }], find), null);
  });

  it('will not swap one prescribed exercise twice', () => {
    const plan = applyEdits(coachs, [{ exerciseId: 'c', replaces: 'a', sets: 3 }, { exerciseId: 'd', replaces: 'a', sets: 3 }], find)!;
    assert.deepEqual(changesIn(plan), ['Swapped A for C', 'Added D']);
  });

  it('knows when the coach has since given a different session', () => {
    const plan = applyEdits(coachs, [{ exerciseId: 'c', replaces: 'a', sets: 3 }, { exerciseId: 'd', sets: 2 }], find)!;
    assert.equal(planFits(plan, coachs), true);
    assert.equal(planFits(plan, [written('b'), written('c')]), false);
    assert.equal(planFits(plan, [written('b')]), false);
  });

  it('survives the round trip a save makes', () => {
    const once = applyEdits(coachs, [{ exerciseId: 'c', replaces: 'a', sets: 4 }], find)!;
    assert.deepEqual(applyEdits(coachs, toEdits(once), find), once);
    assert.equal(swapItem(coachs[0], ex('c')).swappedFrom?.name, 'A');
  });
});

describe('reading what a browser sent', () => {
  it('drops junk and repeats, and holds sets to a sane range', () => {
    const edits = readEdits([null, { exerciseId: 7 }, { exerciseId: 'a', sets: 99 }, { exerciseId: 'a', sets: 2 }, { exerciseId: 'b', sets: 'x' }]);
    assert.deepEqual(edits.map((e) => [e.exerciseId, e.sets]), [['a', 10], ['b', 3]]);
    assert.deepEqual(readEdits('no'), []);
  });

  it('falls back to the exercise for blank reps, and keeps "no rest"', () => {
    const plank = ex('p', { defaultReps: '30s', defaultRestSeconds: 60 });
    assert.equal(planItem(plank, { reps: '  ' }).reps, '30s');
    assert.equal(planItem(plank).restSeconds, 60);
    assert.equal(planItem(plank, { restSeconds: null }).restSeconds, null);
  });
});

describe('finding an exercise', () => {
  const bench = ex('bench', { movementPattern: 'push', muscleGroups: ['Chest', 'Triceps'] });
  const db = ex('db', { name: 'Dumbbell Bench', movementPattern: 'push', muscleGroups: ['Chest', 'Triceps'], equipment: ['Dumbbells'] });
  const raise = ex('raise', { movementPattern: 'push', muscleGroups: ['Shoulders'] });
  const calf = ex('calf', { movementPattern: 'calf', muscleGroups: ['Soleus'] });

  it('offers the closest match first and nothing unrelated', () => {
    assert.deepEqual(similarTo(bench, [calf, raise, bench, db]).map((e) => e.id), ['db', 'raise']);
    assert.deepEqual(similarTo(bench, [db, raise], new Set(['db'])).map((e) => e.id), ['raise']);
  });

  it('matches every word, in any field', () => {
    assert.deepEqual(searchExercises([bench, db, calf], 'chest dumb').map((e) => e.id), ['db']);
    assert.equal(searchExercises([bench, db, calf], '  ').length, 3);
  });
});

it('estimates a session to the nearest five minutes', () => {
  assert.equal(estimateMinutes(Array.from({ length: 6 }, () => ({ sets: 3, restSeconds: 90 }))), 40);
});
