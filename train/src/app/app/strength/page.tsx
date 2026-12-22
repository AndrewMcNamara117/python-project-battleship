import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppPage } from '@/components/app/PageHeader';
import { AppHeader } from '@/components/forge/AppHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { requireSession } from '@/lib/auth';
import { getRepo } from '@/lib/data';
import { addDays, endOfWeek, formatDayMonth, startOfWeek, toISODate, WEEKDAY_FULL, weekdayIndex } from '@/lib/domain/dates';
import { liftHistory } from '@/lib/domain/strength-log';
import type { ScheduledWorkout, StrengthSession } from '@/lib/domain/types';
import { estimateMinutes, planFits, prescribedPlan, toOption } from '@/lib/domain/workout-plan';
import { exercisesToChooseFrom } from '@/lib/strength-library';
import type { StrengthExercise } from '@/lib/domain/library';
import { DoToday } from './DoToday';
import { SessionPlayer } from './SessionPlayer';

export const metadata: Metadata = { title: 'Strength' };

type Params = Record<string, string | string[] | undefined>;

/** The gym: choose a session, or play the one chosen. */
export default async function StrengthPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { session: scheduledId, own } = await searchParams;
  if (typeof scheduledId === 'string') return Play({ scheduledId });
  if (typeof own === 'string') return Play({ ownId: own });
  return <Choose />;
}

/* ------------------------------------------------------------------ choose */

async function Choose() {
  const { userId } = await requireSession();
  const repo = await getRepo();
  const today = toISODate(new Date());
  const weekEnd = endOfWeek(today);

  const [scheduled, logged] = await Promise.all([
    repo.listScheduled(userId, startOfWeek(today), addDays(today, 14)),
    repo.listStrengthSessions(userId, addDays(today, -90), today),
  ]);
  const gym = scheduled.filter((w) => w.type === 'strength');
  const todays = gym.filter((w) => w.date === today);
  // one gym session a day: with today's done, another is for its own day
  const canMove = !todays.some((w) => w.status === 'completed');
  const others = gym.filter((w) => w.date !== today && w.status !== 'completed');
  const minutes = new Map(
    await Promise.all(
      todays.map(async (w) => {
        const plan = prescribedPlan(await repo.listComponents(w.id), () => undefined);
        return [w.id, { count: plan.length, minutes: w.durationMinutes ?? estimateMinutes(plan) }] as const;
      }),
    ),
  );

  const mine = logged.filter((s) => s.isOwn).sort((a, b) => b.date.localeCompare(a.date));
  const unfinished = mine.filter((s) => s.date === today && s.status !== 'completed');
  // the last time each was done, so a favourite is one tap away
  const favourites = mine
    .filter((s) => s.logs.some((l) => l.completed) && !unfinished.includes(s))
    .filter((s, i, all) => all.findIndex((x) => x.name === s.name) === i)
    .slice(0, 4);

  return (
    <AppPage>
      <AppHeader title="Strength" />
      <div className="mx-auto mt-5 max-w-[640px] space-y-7">
        <section aria-labelledby="gym-today">
          <h2 id="gym-today" className="im-micro-lg">
            Today
          </h2>
          <div className="mt-3 space-y-3">
            {todays.map((w) => {
              const about = minutes.get(w.id);
              const started = logged.some((s) => s.scheduledWorkoutId === w.id && s.logs.length > 0);
              return (
                <Panel key={w.id} className="p-5 sm:p-6">
                  <p className="im-display text-[1.4rem] text-ink">{w.name}</p>
                  <p className="mt-1 text-[15px] text-ink-secondary">
                    {w.status === 'completed'
                      ? 'Done. Nice work.'
                      : `${about?.count ?? 0} exercises, about ${about?.minutes ?? 45} min`}
                  </p>
                  <ButtonLink
                    href={`/app/strength?session=${w.id}`}
                    size="lg"
                    variant={w.status === 'completed' ? 'ghost' : 'solid'}
                    className="mt-4 w-full"
                  >
                    {w.status === 'completed' ? 'View session' : started ? 'Carry on' : 'Start'}
                  </ButtonLink>
                </Panel>
              );
            })}
            {todays.length === 0 && (
              <Panel className="p-5">
                <p className="text-[15px] leading-relaxed text-ink-body">No gym session on your plan today.</p>
              </Panel>
            )}
            {unfinished.map((s) => (
              <Panel key={s.id} className="flex items-center justify-between gap-4 p-5">
                <div className="min-w-0">
                  <p className="truncate text-[16px] font-semibold text-ink">{s.name}</p>
                  <p className="text-[14px] text-ink-secondary">Your own workout</p>
                </div>
                <ButtonLink href={`/app/strength?own=${s.id}`} size="sm" className="shrink-0">
                  Carry on
                </ButtonLink>
              </Panel>
            ))}
          </div>
        </section>

        {others.length > 0 && (
          <section aria-labelledby="gym-plan">
            <h2 id="gym-plan" className="im-micro-lg">
              Also on your plan
            </h2>
            <Panel className="mt-3 px-5 py-2">
              <ul className="divide-y divide-hairline">
                {others.map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-4 py-3">
                    <Link href={`/app/strength?session=${w.id}`} className="min-w-0 flex-1">
                      <span className="block text-[16px] font-semibold text-ink">{w.name}</span>
                      <span className="block text-[14px] text-ink-secondary">{dayOf(w, weekEnd)}</span>
                    </Link>
                    {canMove && w.date <= weekEnd ? (
                      <DoToday id={w.id} name={w.name} today={today} />
                    ) : (
                      <span aria-hidden className="text-[18px] text-ink-tertiary">
                        ›
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>
          </section>
        )}

        <section aria-labelledby="gym-own">
          <h2 id="gym-own" className="im-micro-lg">
            Your own
          </h2>
          <div className="mt-3 space-y-3">
            <ButtonLink href="/app/strength/new" variant="ghost" size="lg" className="w-full">
              Start your own workout
            </ButtonLink>
            {favourites.length > 0 && (
              <Panel className="px-5 py-2">
                <ul className="divide-y divide-hairline">
                  {favourites.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-[16px] font-semibold text-ink">{s.name}</p>
                        <p className="text-[14px] text-ink-secondary">Last done {formatDayMonth(s.date)}</p>
                      </div>
                      <ButtonLink
                        href={`/app/strength/new?again=${s.id}`}
                        variant="ghost"
                        size="sm"
                        className="shrink-0"
                        aria-label={`Do ${s.name} again`}
                      >
                        Again
                      </ButtonLink>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </section>
      </div>
    </AppPage>
  );
}

const dayOf = (w: ScheduledWorkout, weekEnd: string) =>
  w.date <= weekEnd ? WEEKDAY_FULL[weekdayIndex(w.date)] : `${WEEKDAY_FULL[weekdayIndex(w.date)]} ${formatDayMonth(w.date)}`;

/* -------------------------------------------------------------------- play */

/**
 * The session an athlete plays is their own copy, not the coach's template.
 *
 * It is built from the components saved against this scheduled session, so a
 * coach reworking the template in their library changes nothing here. What the
 * athlete was given is what the athlete sees — plus anything they changed.
 */
async function Play({ scheduledId, ownId }: { scheduledId?: string; ownId?: string }) {
  const { userId } = await requireSession();
  const repo = await getRepo();
  const today = toISODate(new Date());

  const scheduled = scheduledId ? await repo.getScheduled(scheduledId).catch(() => null) : null;
  const ownRow = ownId ? await repo.getStrengthSession(ownId).catch(() => null) : null;
  // a stale or borrowed link goes back to the choice, not to an error
  if (scheduledId && (!scheduled || scheduled.athleteId !== userId || scheduled.type !== 'strength')) redirect('/app/strength');
  if (ownId && (!ownRow || ownRow.athleteId !== userId || !ownRow.isOwn)) redirect('/app/strength');

  const date = scheduled?.date ?? ownRow?.date ?? today;
  const components = scheduled ? await repo.listComponents(scheduled.id) : [];

  // half a year back: enough to find the last time a movement came round
  const [choices, logged] = await Promise.all([
    exercisesToChooseFrom(repo),
    repo.listStrengthSessions(userId, addDays(date, -182), addDays(today, 14)),
  ]);
  const existing: StrengthSession | undefined = ownRow ?? logged.find((s) => s.scheduledWorkoutId === scheduled?.id);

  // prescribed exercises need not be among the choices: a coach can prescribe
  // one they keep private, and the athlete may still read it
  const known = new Map(choices.map((e) => [e.id, e]));
  const wanted = [...components.map((c) => c.strengthExerciseId), ...(existing?.plan ?? []).map((p) => p.exerciseId)];
  const extra = await Promise.all(
    [...new Set(wanted)].flatMap((id) => (id && !known.has(id) ? [repo.getStrengthExercise(id).catch(() => null)] : [])),
  );
  const all: StrengthExercise[] = [...choices, ...extra.flatMap((e) => (e ? [e] : []))];
  const names = new Map(all.map((e) => [e.id, e.name]));
  const prescribed = prescribedPlan(components, (id) => names.get(id));
  // changes made before the coach replaced the session belong to the old one,
  // unless it has already been trained
  const keeps =
    existing?.plan && (existing.isOwn || existing.logs.some((l) => l.completed) || planFits(existing.plan, prescribed));
  const plan = keeps ? existing.plan! : prescribed;

  const earlier = logged.filter((s) => s.id !== existing?.id);
  const trained = new Set(earlier.flatMap((s) => s.logs.map((l) => l.exerciseId)));
  const history = Object.fromEntries([...trained].map((id) => [id, liftHistory(earlier, id, date)]));
  const name = scheduled?.name ?? ownRow?.name ?? 'Strength';

  return (
    <AppPage>
      <Link href="/app/strength" className="mb-3 inline-flex min-h-11 items-center text-[14px] font-semibold text-ink-secondary hover:text-mint">
        ‹ All workouts
      </Link>
      <AppHeader
        title={name}
        answer={ownRow ? 'Your own workout' : date === today ? 'Today' : `${WEEKDAY_FULL[weekdayIndex(date)]} ${formatDayMonth(date)}`}
      />

      {plan.length ? (
        <div className="mt-5">
          <SessionPlayer
            key={scheduled?.id ?? ownRow?.id}
            name={name}
            initialPlan={plan}
            prescribed={prescribed}
            exercises={all.map(toOption)}
            choices={choices.map((e) => e.id)}
            scheduledWorkoutId={scheduled?.id ?? null}
            sessionId={ownRow?.id ?? null}
            initialLogs={existing?.logs ?? []}
            initialComplete={existing?.status === 'completed'}
            initialNotes={existing?.notes ?? null}
            initialMinutes={existing?.durationMinutes ?? null}
            history={history}
          />
        </div>
      ) : (
        <Panel className="mt-8 p-8">
          <p className="text-[14px] leading-relaxed text-ink-secondary">
            {name} is on your plan, but its exercises haven’t been added yet. Ask your coach — it opens here once they are.
          </p>
        </Panel>
      )}
    </AppPage>
  );
}
