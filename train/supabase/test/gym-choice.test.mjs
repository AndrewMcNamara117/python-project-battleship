import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createTestDatabase } from './harness.mjs';

/** 0030: athletes choosing and changing gym sessions, and what that must never let them do. */

let t, coach, otherCoach, athlete, stranger, bench;
const PLAN = JSON.stringify([{ exerciseId: 'x', name: 'Bench', sets: 3 }]);
const own = (who, over = {}) => {
  const r = { is_own: true, name: 'Arms', plan: PLAN, scheduled_workout_id: null, status: 'scheduled', ...over };
  return [
    `insert into strength_sessions (athlete_id, date, is_own, name, plan, scheduled_workout_id, status)
     values ($1, current_date, $2, $3, $4::jsonb, $5, $6) returning id`,
    [who, r.is_own, r.name, r.plan, r.scheduled_workout_id, r.status],
  ];
};

before(async () => {
  t = await createTestDatabase();
  coach = await t.signUp('c@im.ie'); otherCoach = await t.signUp('c2@im.ie');
  athlete = await t.signUp('a@im.ie'); stranger = await t.signUp('s@im.ie');
  await t.setRole(coach, 'coach'); await t.setRole(otherCoach, 'coach');
  await t.asService(`insert into coach_athlete_links (coach_id,athlete_id,status) values ($1,$2,'active')`, [coach, athlete]);
  bench = (await t.asService(`select id from strength_exercises where name = 'Barbell Bench Press'`)).rows[0].id;
});
after(async () => t?.close());

describe('exercises to choose from', () => {
  const add = async (owner, visibility, name) => (await t.asUser(owner,
    `insert into strength_exercises (owner_id,visibility,name,category,movement_pattern) values ($1,$2,$3,'push','push') returning id`,
    [owner, visibility, name])).rows[0].id;
  const sees = async (who, id) => (await t.asUser(who, `select 1 from strength_exercises where id=$1`, [id])).rows.length === 1;

  it('shows an athlete the shipped ones, and lets them change none', async () => {
    assert.ok(await sees(athlete, bench));
    await t.expectRefused(athlete, `update strength_exercises set name='mine' where id=$1`, [bench]);
    assert.equal((await t.asService(`select name from strength_exercises where id=$1`, [bench])).rows[0].name, 'Barbell Bench Press');
    assert.ok(await t.expectRefused(athlete,
      `insert into strength_exercises (owner_id,visibility,name,category) values ($1,'private','Mine','push')`, [athlete]));
  });

  it('shows what their own coach shares, never what is private or another coach’s', async () => {
    const shared = await add(coach, 'shared', 'Coach Special');
    const secret = await add(coach, 'private', 'Coach Secret');
    const foreign = await add(otherCoach, 'shared', 'Other Special');
    assert.ok(await sees(athlete, shared));
    assert.equal(await sees(athlete, secret), false);
    assert.equal(await sees(athlete, foreign), false);
    assert.equal(await sees(stranger, shared), false);
    await t.asService(`update coach_athlete_links set status='ended' where coach_id=$1`, [coach]);
    assert.equal(await sees(athlete, shared), false, 'and not after the coaching ends');
    await t.asService(`update coach_athlete_links set status='active' where coach_id=$1`, [coach]);
  });

  it('shows nothing to somebody signed out', async () => {
    // an anonymous request: claims with no subject at all
    await t.db.exec(`set role authenticated; select set_config('request.jwt.claims', '{"role":"anon"}', false)`);
    const { rows } = await t.db.query('select 1 from strength_exercises');
    await t.db.exec('reset role');
    assert.equal(rows.length, 0);
  });
});

describe('an own workout', () => {
  it('is stored, read by the coach and nobody else', async () => {
    const { rows: [{ id }] } = await t.asUser(athlete, ...own(athlete));
    const reads = async (who) => (await t.asUser(who, `select is_own, name from strength_sessions where id=$1`, [id])).rows;
    assert.deepEqual(await reads(coach), [{ is_own: true, name: 'Arms' }]);
    assert.deepEqual(await reads(otherCoach), []);
    assert.deepEqual(await reads(stranger), []);
  });

  it('several fit in one day', async () => {
    await t.asUser(athlete, ...own(athlete, { name: 'Two' }));
    await t.asUser(athlete, ...own(athlete, { name: 'Three' }));
  });

  it('earns no points', async () => {
    await t.asUser(athlete, ...own(athlete, { status: 'completed' }));
    assert.equal((await t.asService(`select count(*)::int n from forge_score_events where athlete_id=$1`, [athlete])).rows[0].n, 0);
  });

  it('cannot be passed off as a session on the plan', async () => {
    const { rows: [{ id }] } = await t.asService(
      `insert into scheduled_workouts (athlete_id,date,type,name,intensity) values ($1,current_date,'strength','Upper A','easy') returning id`, [athlete]);
    assert.match(await t.expectRefused(athlete, ...own(athlete, { scheduled_workout_id: id })), /own_is_unplanned/);
  });

  it('needs a name and exercises, and holds the list to a sane length', async () => {
    assert.ok(await t.expectRefused(athlete, ...own(athlete, { name: null })));
    assert.ok(await t.expectRefused(athlete, ...own(athlete, { plan: null })));
    assert.ok(await t.expectRefused(athlete, ...own(athlete, { plan: '{"a":1}' })));
    assert.ok(await t.expectRefused(athlete, ...own(athlete, { plan: JSON.stringify(Array(41).fill({})) })));
  });

  it('cannot be written for somebody else', async () => {
    assert.ok(await t.expectRefused(stranger, ...own(athlete)));
  });
});
