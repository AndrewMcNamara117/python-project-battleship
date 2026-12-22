import 'server-only';
import type { IronMilesRepo } from '@/lib/data/repo';
import type { StrengthExercise } from '@/lib/domain/library';

/**
 * The exercises an athlete may choose from: the shipped ones and those their
 * coach has shared. Postgres decides this (0030); the filter keeps demo mode,
 * and a coach looking at their own athlete view, to the same list.
 */
export async function exercisesToChooseFrom(repo: IronMilesRepo): Promise<StrengthExercise[]> {
  return (await repo.listStrengthExercises()).filter((e) => e.visibility !== 'private');
}
