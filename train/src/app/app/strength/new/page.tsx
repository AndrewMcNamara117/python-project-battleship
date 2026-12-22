import type { Metadata } from 'next';
import { AppPage } from '@/components/app/PageHeader';
import { AppHeader } from '@/components/forge/AppHeader';
import { requireSession } from '@/lib/auth';
import { getRepo } from '@/lib/data';
import { toOption } from '@/lib/domain/workout-plan';
import { exercisesToChooseFrom } from '@/lib/strength-library';
import { OwnWorkout } from './OwnWorkout';

export const metadata: Metadata = { title: 'Your own workout' };

export default async function OwnWorkoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSession();
  const repo = await getRepo();
  const { again } = await searchParams;
  const options = (await exercisesToChooseFrom(repo)).map(toOption);

  // "Do it again" opens a past one ready to start, or to change first
  const past = typeof again === 'string' ? await repo.getStrengthSession(again).catch(() => null) : null;
  const from = past && past.isOwn && past.athleteId === session.userId ? past : null;
  const available = new Set(options.map((o) => o.id));

  return (
    <AppPage>
      <AppHeader title="Your own workout" />
      <OwnWorkout
        options={options}
        initialName={from?.name ?? ''}
        initialRows={(from?.plan ?? [])
          .filter((p) => available.has(p.exerciseId))
          .map((p) => ({
            exerciseId: p.exerciseId,
            name: p.name,
            sets: p.sets,
            reps: p.reps,
            rest: String(p.restSeconds ?? 0),
            notes: '',
          }))}
      />
    </AppPage>
  );
}
