import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEMO_ATHLETE_ID } from '@/data/demo-seed';
import { toISODate } from '@/lib/domain/dates';
import type { StrengthSession } from '@/lib/domain/types';
import { DemoRepo } from './demo-repo.ts';

/** The demo's side of supabase/test/gym-choice.test.mjs. */

const today = toISODate(new Date());
const own = (over: Partial<StrengthSession> = {}): StrengthSession => ({
  id: 'new', athleteId: DEMO_ATHLETE_ID, scheduledWorkoutId: null, templateId: null, date: today, status: 'scheduled',
  logs: [], durationMinutes: null, notes: null, completedAt: null, isOwn: true, name: 'Arms', plan: [], ...over,
});

describe('own workouts in the demo', () => {
  it('are each their own row, and saving one again updates it', async () => {
    const repo = new DemoRepo();
    const a = await repo.saveStrengthSession(own());
    const b = await repo.saveStrengthSession(own({ name: 'Legs' }));
    assert.notEqual(a.id, b.id);
    await repo.saveStrengthSession({ ...a, notes: 'again' });
    const mine = (await repo.listStrengthSessions(DEMO_ATHLETE_ID, today, today)).filter((s) => s.isOwn);
    assert.deepEqual(mine.map((s) => [s.name, s.notes]).sort(), [['Arms', 'again'], ['Legs', null]]);
  });

  it('earn no points and never sit on the plan', async () => {
    const repo = new DemoRepo();
    const before = (await repo.listForgeEvents(DEMO_ATHLETE_ID)).filter((e) => e.kind === 'strength_completed').length;
    await repo.saveStrengthSession(own({ status: 'completed' }));
    assert.equal((await repo.listForgeEvents(DEMO_ATHLETE_ID)).filter((e) => e.kind === 'strength_completed').length, before);
    await assert.rejects(() => repo.saveStrengthSession(own({ scheduledWorkoutId: 'sw' })), /never on the plan/);
  });

  it('a prescribed session keeps one row when it moves day', async () => {
    const repo = new DemoRepo();
    const base = own({ isOwn: false, name: null, plan: null, scheduledWorkoutId: 'sw-moved', id: 'ss-a' });
    await repo.saveStrengthSession({ ...base, date: '2026-01-05' });
    await repo.saveStrengthSession({ ...base, id: 'ss-b', date: '2026-01-07' });
    const rows = await repo.listStrengthSessions(DEMO_ATHLETE_ID, '2026-01-01', '2026-01-31');
    assert.deepEqual(rows.filter((r) => r.scheduledWorkoutId === 'sw-moved').map((r) => r.date), ['2026-01-07']);
  });
});
