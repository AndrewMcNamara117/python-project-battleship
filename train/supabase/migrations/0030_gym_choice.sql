-- 0030: choosing and changing a gym session
--
-- Athletes can now build their own workout, and swap or add exercises inside a
-- prescribed one. Three things follow:
--   1. the session row records what was actually played, not just what was lifted
--   2. an athlete may read the exercises there are to choose from
--   3. the shipped exercise list covers a normal gym, not only runners' work

-- ---------- 1. what was played ----------
-- plan is null when the session was done exactly as prescribed. Each entry
-- carries the exercise's name, so a log still reads after an exercise is
-- archived, and what it replaced, so a coach can see the change.
alter table strength_sessions
  add column if not exists is_own boolean not null default false,
  add column if not exists name   text,
  add column if not exists plan   jsonb;

alter table strength_sessions
  add constraint strength_sessions_plan_is_list
    check (plan is null or (jsonb_typeof(plan) = 'array' and jsonb_array_length(plan) <= 40)),
  add constraint strength_sessions_name_length
    check (name is null or char_length(name) between 1 and 80),
  -- an athlete's own workout is never on the coach's plan, so it can never
  -- complete a prescribed session or earn the points for one (0024)
  add constraint strength_sessions_own_is_unplanned
    check (not is_own or (scheduled_workout_id is null and name is not null and plan is not null));

-- ---------- 2. exercises an athlete may choose from ----------
-- Shipped ones, and those their own coach has shared. An exercise a coach
-- keeps private stays private until it is prescribed, exactly as before.
drop policy if exists strength_ex_read on strength_exercises;
create policy strength_ex_read on strength_exercises
  for select using (
    im_can_read_library(visibility, owner_id)
    or (auth.uid() is not null and visibility = 'system')
    or (visibility = 'shared' and exists (
      select 1 from coach_athlete_links l
       where l.coach_id = strength_exercises.owner_id
         and l.athlete_id = auth.uid()
         and l.status = 'active'
    ))
    or exists (
      select 1 from session_components c
       where c.strength_exercise_id = strength_exercises.id
         and c.athlete_id = auth.uid()
    )
  );

-- ---------- 3. the everyday gym ----------
-- calf raises were filed as pushes, so a bench press offered them as a swap
update strength_exercises set movement_pattern = 'calf'
 where visibility = 'system' and name in ('Straight-Leg Calf Raise', 'Bent-Knee Calf Raise');

-- starting points for what already ships; a coach's prescription still wins
update strength_exercises set
  default_sets = coalesce(default_sets, case when movement_pattern = 'mobility' then 2 else 3 end),
  default_reps = coalesce(default_reps, case
    when name in ('Copenhagen Plank', 'Side Plank with Top-Leg Raise') then '30s'
    when name = 'Farmer Carry' then '40m'
    when name = 'Pogo Hops' then '20'
    when name in ('Box Jump (step down)', 'Trap-Bar Deadlift', 'Pull-Up', 'Nordic Hamstring Curl (eccentric)') then '5'
    when movement_pattern = 'calf' then '12'
    when name in ('Dead Bug', 'Push-Up') then '10'
    else '8' end),
  default_rest_seconds = coalesce(default_rest_seconds, case
    when movement_pattern = 'mobility' then 30
    when movement_pattern in ('core', 'calf') then 60
    when name = 'Trap-Bar Deadlift' then 150
    else 90 end)
 where visibility = 'system';

insert into strength_exercises (id, owner_id, visibility, name, category, movement_pattern,
  muscle_groups, cues, regressions, progressions, equipment, is_unilateral, tags,
  default_sets, default_reps, default_rest_seconds) values
  ('00000000-0000-4000-8001-000000000021', null, 'system', 'Barbell Bench Press', 'push', 'push', array['Chest','Triceps','Shoulders'], array['Shoulder blades pulled together','Bar to the lower chest','Feet stay planted'], array['Push-up','Dumbbell bench press'], array['Add load','Pause on the chest'], array['Barbell','Bench'], false, array['push'], 3, '8', 120),
  ('00000000-0000-4000-8001-000000000022', null, 'system', 'Dumbbell Bench Press', 'push', 'push', array['Chest','Triceps','Shoulders'], array['Wrists over elbows','Lower until you feel a stretch','Press up and slightly in'], array['Push-up'], array['Add load','Incline bench'], array['Dumbbells','Bench'], false, array['push'], 3, '10', 90),
  ('00000000-0000-4000-8001-000000000023', null, 'system', 'Incline Dumbbell Press', 'push', 'push', array['Chest','Shoulders','Triceps'], array['Bench at about 30 degrees','Elbows a little in front of the body','Control the way down'], array['Incline push-up'], array['Add load','Slow lower'], array['Dumbbells','Bench'], false, array['push'], 3, '10', 90),
  ('00000000-0000-4000-8001-000000000024', null, 'system', 'Overhead Press', 'push', 'push', array['Shoulders','Triceps','Core'], array['Squeeze the glutes, ribs down','Bar close to the face','Finish with the arms by the ears'], array['Seated dumbbell press'], array['Add load','Push press'], array['Barbell'], false, array['push'], 3, '8', 120),
  ('00000000-0000-4000-8001-000000000025', null, 'system', 'Dumbbell Shoulder Press', 'push', 'push', array['Shoulders','Triceps'], array['Sit tall, ribs down','Press straight up','Lower to ear height'], array['Lighter dumbbells, seated'], array['Standing','Add load'], array['Dumbbells','Bench'], false, array['push'], 3, '10', 90),
  ('00000000-0000-4000-8001-000000000026', null, 'system', 'Lateral Raise', 'push', 'push', array['Shoulders'], array['Slight bend in the elbow','Lift to shoulder height','No swinging'], array['Lighter dumbbells'], array['Pause at the top'], array['Dumbbells'], false, array['push'], 3, '12', 60),
  ('00000000-0000-4000-8001-000000000027', null, 'system', 'Triceps Pushdown', 'push', 'push', array['Triceps'], array['Elbows stay by your sides','Straighten fully','Slow on the way up'], array['Lighter load'], array['Rope attachment','Pause at the bottom'], array['Cable machine'], false, array['push'], 3, '12', 60),
  ('00000000-0000-4000-8001-000000000028', null, 'system', 'Barbell Row', 'pull', 'pull', array['Lats','Mid-back','Biceps'], array['Hinge and hold it','Pull to the belly button','Back stays flat'], array['Chest-supported row'], array['Add load','Pause at the top'], array['Barbell'], false, array['pull'], 3, '8', 120),
  ('00000000-0000-4000-8001-000000000029', null, 'system', 'Seated Cable Row', 'pull', 'pull', array['Mid-back','Lats','Biceps'], array['Sit tall','Pull the elbows back, not up','Full stretch forward'], array['Lighter load'], array['Pause at the body','Single arm'], array['Cable machine'], false, array['pull'], 3, '10', 90),
  ('00000000-0000-4000-8001-000000000030', null, 'system', 'Lat Pulldown', 'pull', 'pull', array['Lats','Biceps'], array['Chest up','Pull to the collarbone','Control the way up'], array['Band pulldown'], array['Pull-up','Slow return'], array['Cable machine'], false, array['pull'], 3, '10', 90),
  ('00000000-0000-4000-8001-000000000031', null, 'system', 'Face Pull', 'pull', 'pull', array['Rear shoulders','Mid-back'], array['Pull to the forehead','Elbows high','Finish with thumbs back'], array['Band pull-apart'], array['Pause at the face'], array['Cable machine','Band'], false, array['pull'], 3, '15', 60),
  ('00000000-0000-4000-8001-000000000032', null, 'system', 'Biceps Curl', 'pull', 'pull', array['Biceps'], array['Elbows stay still','Full range','No swinging'], array['Lighter dumbbells'], array['Slow lower','Hammer grip'], array['Dumbbells'], false, array['pull'], 3, '12', 60),
  ('00000000-0000-4000-8001-000000000033', null, 'system', 'Back Squat', 'squat', 'squat', array['Quads','Glutes','Core'], array['Brace before you bend','Knees follow the toes','Drive up through the whole foot'], array['Goblet squat','Box squat'], array['Add load','Pause at the bottom'], array['Barbell','Rack'], false, array['squat'], 3, '6', 150),
  ('00000000-0000-4000-8001-000000000034', null, 'system', 'Leg Press', 'squat', 'squat', array['Quads','Glutes'], array['Lower back stays on the pad','Knees follow the toes','Do not lock the knees hard'], array['Lighter load, shorter range'], array['Single leg','Slow lower'], array['Leg press machine'], false, array['squat'], 3, '10', 120),
  ('00000000-0000-4000-8001-000000000035', null, 'system', 'Leg Extension', 'squat', 'squat', array['Quads'], array['Sit back into the pad','Straighten fully','Slow on the way down'], array['Lighter load'], array['Single leg','Pause at the top'], array['Leg extension machine'], false, array['squat'], 3, '12', 60),
  ('00000000-0000-4000-8001-000000000036', null, 'system', 'Romanian Deadlift', 'hinge', 'hinge', array['Hamstrings','Glutes','Back'], array['Push the hips back','Bar stays close to the legs','Stop when the hamstrings tighten'], array['Dumbbell Romanian deadlift'], array['Add load','Slow lower'], array['Barbell'], false, array['hinge'], 3, '8', 120),
  ('00000000-0000-4000-8001-000000000037', null, 'system', 'Leg Curl', 'hinge', 'hinge', array['Hamstrings'], array['Hips stay down','Squeeze at the end','Slow on the way back'], array['Lighter load'], array['Single leg','Slow lower'], array['Leg curl machine'], false, array['hinge'], 3, '12', 60),
  ('00000000-0000-4000-8001-000000000038', null, 'system', 'Walking Lunge', 'lunge', 'lunge', array['Quads','Glutes'], array['Long, steady steps','Back knee just off the floor','Stay tall'], array['Split squat, holding a rail'], array['Add dumbbells'], array['Dumbbells'], true, array['lunge'], 3, '10', 90),
  ('00000000-0000-4000-8001-000000000039', null, 'system', 'Front Plank', 'core', 'core', array['Core'], array['Body in one line','Squeeze the glutes','Keep breathing'], array['Knees down'], array['Lift one foot','Longer holds'], '{}', false, array['core'], 3, '30s', 60);
