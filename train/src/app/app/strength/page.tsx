import type { Metadata } from 'next';
import { AppPage } from '@/components/app/PageHeader';
import { AppHeader } from '@/components/forge/AppHeader';
import { More } from '@/components/ui/More';
import { Panel } from '@/components/ui/Panel';
import { loadAthleteContext } from '@/lib/app-data';
import { getRepo } from '@/lib/data';
import { addDays, formatDayMonth } from '@/lib/domain/dates';
import { liftHistory } from '@/lib/domain/strength-log';
import type { SessionComponent } from '@/lib/domain/programme';
import type { StrengthExercise, StrengthSetPrescription, StrengthTemplate } from '@/lib/domain/types';
import { SessionPlayer } from './SessionPlayer';

export const metadata: Metadata = { title: 'Strength' };

/**
 * The session an athlete plays is their own copy, not the coach's template.
 *
 * It is built from the components saved against this scheduled session, so a
 * coach reworking the template in their library changes nothing here. What the
 * athlete was given is what the athlete sees.
 */
function toPrescriptions(components: SessionComponent[]): StrengthSetPrescription[] {
  return components
    .filter((c) => c.kind === 'exercise')
    .map((c, i) => ({
      exerciseId: c.strengthExerciseId ?? c.id,
      order: i,
      sets: c.sets ?? 3,
      reps: c.reps ?? '8',
      tempo: c.tempo,
      restSeconds: c.restSeconds,
      rpeTarget: c.rpeTarget,
      notes: c.notes,
    }));
}

export default async function StrengthPage() {
  const ctx = await loadAthleteContext();
  const repo = await getRepo();

  // the session to play: today's if there is one, otherwise the next prescribed
  const upcoming = await repo.listScheduled(ctx.session.userId, ctx.today, addDays(ctx.today, 14));
  const target =
    upcoming.find((w) => w.type === 'strength' && w.date === ctx.today) ??
    upcoming.find((w) => w.type === 'strength');

  const upcomingStrength = upcoming.filter((w) => w.type === 'strength');

  const componentsBySession = new Map<string, SessionComponent[]>();
  await Promise.all(
    upcomingStrength.map(async (w) => componentsBySession.set(w.id, await repo.listComponents(w.id))),
  );

  const targetComponents = target ? (componentsBySession.get(target.id) ?? []) : [];
  const blocks = toPrescriptions(targetComponents);

  // the movements this session actually names — an athlete can read these and
  // nothing else in the library
  const exercises = (
    await Promise.all(
      [...new Set(targetComponents.map((c) => c.strengthExerciseId).filter(Boolean))].map((id) =>
        repo.getStrengthExercise(id as string),
      ),
    )
  ).filter(Boolean) as unknown as StrengthExercise[];

  const template: StrengthTemplate | null =
    target && blocks.length
      ? {
          id: target.id,
          name: target.name,
          category: 'foundation',
          description: target.mainSet ?? '',
          estimatedMinutes: target.durationMinutes ?? 45,
          blocks,
          ownerId: null,
          isShared: false,
        }
      : null;

  // half a year back: enough to find the last time a movement came round
  const logged = target
    ? await repo.listStrengthSessions(ctx.session.userId, addDays(target.date, -182), target.date)
    : [];
  const existing = target ? logged.find((s) => s.scheduledWorkoutId === target.id) : undefined;
  const history = target
    ? Object.fromEntries(blocks.map((b) => [b.exerciseId, liftHistory(logged, b.exerciseId, target.date)]))
    : {};


  return (
    <AppPage>
      <AppHeader
        title={target?.name ?? 'Strength'}
        answer={target ? (target.date === ctx.today ? 'Today' : formatDayMonth(target.date)) : undefined}
      />

      {template ? (
        <div className="mt-5">
          <SessionPlayer
            template={template}
            exercises={exercises}
            scheduledWorkoutId={target?.id ?? null}
            date={target?.date ?? ctx.today}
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
            {target
              ? `${target.name} is on your plan, but its exercises haven’t been added yet. Ask your coach — it opens here once they are.`
              : 'No strength session prescribed yet. Your coach adds these to your calendar — when one is scheduled, it opens here.'}
          </p>
        </Panel>
      )}

      {upcomingStrength.filter((w) => w.id !== target?.id).length > 0 && (
        <Panel className="mx-auto mt-4 max-w-[640px] px-5 py-1.5">
          <More label="Coming up">
            <ul className="space-y-3 pb-3">
              {upcomingStrength
                .filter((w) => w.id !== target?.id)
                .map((w) => (
                  <li key={w.id} className="flex items-baseline justify-between gap-4 text-[15px]">
                    <span>{w.name}</span>
                    <span className="shrink-0 text-[14px] text-ink-secondary">{formatDayMonth(w.date)}</span>
                  </li>
                ))}
            </ul>
          </More>
        </Panel>
      )}
    </AppPage>
  );
}
