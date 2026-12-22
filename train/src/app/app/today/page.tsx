import type { Metadata } from 'next';
import Link from 'next/link';
import { AppPage } from '@/components/app/PageHeader';
import { LogSessionForm } from '@/components/app/LogSessionForm';
import { AppHeader, SectionHeading } from '@/components/forge/AppHeader';
import { CompletedSummary } from '@/components/forge/CompletedSummary';
import { EmptyState } from '@/components/forge/EmptyState';
import { WeekStrip } from '@/components/forge/WeekStrip';
import { SessionCard, SessionRow } from '@/components/forge/SessionCard';
import { Rise } from '@/components/motion/Rise';
import { ButtonLink } from '@/components/ui/Button';
import { Panel } from '@/components/ui/Panel';
import { loadAthleteContext } from '@/lib/app-data';
import { getRepo } from '@/lib/data';
import { addDays, formatDistance, formatLongDate } from '@/lib/domain/dates';

export const metadata: Metadata = { title: 'Today' };

/**
 * TODAY — the execution screen.
 *
 * Answers three questions in order, and nothing else competes with them:
 *   What am I doing today?   the session, at lead size
 *   Why am I doing it?       the purpose line inside the card
 *   How do I execute it?     structure, then the log form directly beneath
 *
 * Everything secondary — FORGE, what is next — sits in a side rail on desktop
 * and below the fold on a phone. An athlete standing at the trailhead should
 * never scroll past their session to find out what it is.
 */
export default async function TodayPage() {
  const ctx = await loadAthleteContext();
  const repo = await getRepo();
  const logged = await repo.listCompleted(ctx.session.userId, ctx.today, ctx.today);

  const coachSays = ctx.unreadCount
    ? [...ctx.messages].reverse().find((m) => m.senderId !== ctx.session.userId)
    : undefined;

  const tomorrow = addDays(ctx.today, 1);
  const tomorrowSessions = ctx.week.filter((w) => w.date === tomorrow);
  const units = ctx.profile.units;

  // the session that is the point of today, and any second slot after it
  const ordered = [...ctx.todaySessions].sort((a, b) => a.slot - b.slot);
  const lead = ordered.find((s) => s.type !== 'rest') ?? ordered[0] ?? null;
  const rest = ordered.filter((s) => s.id !== lead?.id);

  return (
    <AppPage>
      <AppHeader
        title={formatLongDate(ctx.today)}
        answer={ctx.daysToRace != null ? `${ctx.daysToRace} days to ${ctx.race?.name ?? 'race day'}` : undefined}
      />

      <div className="mt-6 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:items-start">
        {/* ---- the session ---- */}
        <div className="min-w-0 space-y-5">
          {!lead && (
            <Rise>
              <EmptyState
                title="A clear day."
                body="Nothing is prescribed. Rest is part of the plan — the next session is waiting in your calendar."
                action={
                  <ButtonLink href="/app/calendar" variant="ghost">
                    See the week
                  </ButtonLink>
                }
              />
            </Rise>
          )}

          {lead && (
            <Rise>
              <SessionCard workout={lead} units={units} maxHr={ctx.profile.maxHeartRate} size="lead">
                {lead.type === 'rest' ? (
                  <p className="text-[14px] leading-relaxed text-ink-secondary">
                    Nothing to log. Rest is prescribed work — the adaptation you are training for
                    happens today, not in the session you would replace this with.
                  </p>
                ) : lead.type === 'strength' ? (
                  <ButtonLink href={`/app/strength?session=${lead.id}`} size="lg" className="w-full sm:w-auto">
                    {lead.status === 'completed' ? 'View session' : 'Start session'}
                  </ButtonLink>
                ) : (
                  <>
                  <p className="mb-5 text-[14px] text-ink-secondary">
                    <Link href="/app/activities" className="font-semibold text-mint hover:underline">
                      Import from your watch
                    </Link>
                    ,{' '}
                    <Link href="/app/record" className="font-semibold text-mint hover:underline">
                      record it here
                    </Link>
                    , or log it yourself:
                  </p>
                  <LogSessionForm
                    workout={lead}
                    units={units}
                    logged={(() => {
                      const entry = logged.find((l) => l.scheduledWorkoutId === lead.id);
                      return entry
                        ? {
                            actualDistanceKm: entry.actualDistanceKm,
                            actualDurationMinutes: entry.actualDurationMinutes,
                            rpe: entry.rpe,
                            athleteNotes: entry.athleteNotes,
                            soreness: entry.soreness,
                            sessionRating: entry.sessionRating,
                          }
                        : null;
                    })()}
                  />
                  </>
                )}
              </SessionCard>
            </Rise>
          )}

          {/* what actually happened, once it has */}
          {lead &&
            logged
              .filter((l) => l.scheduledWorkoutId === lead.id)
              .map((entry) => (
                <Rise key={entry.id} delay={60}>
                  <CompletedSummary logged={entry} scheduled={lead} units={units} />
                </Rise>
              ))}

          {/* a second session on the same day */}
          {rest.length > 0 && (
            <div className="space-y-4 pt-2">
              <SectionHeading label="Also today" />
              {rest.map((w, i) => (
                <Rise key={w.id} delay={80 + i * 40}>
                  <SessionCard workout={w} units={units} maxHr={ctx.profile.maxHeartRate} purpose={false} />
                </Rise>
              ))}
            </div>
          )}
        </div>

        {/* ---- context, deliberately secondary ---- */}
        <div className="min-w-0 space-y-5">
          {coachSays && (
            <Rise delay={40}>
              <Link href="/app/coach" className="block">
                <Panel className="p-5 sm:p-6">
                  <p className="im-micro text-mint">New from your coach</p>
                  <p className="mt-1.5 line-clamp-3 text-[15px] leading-relaxed text-ink-body">{coachSays.body}</p>
                </Panel>
              </Link>
            </Rise>
          )}

          <Rise delay={60}>
            <WeekStrip
              week={ctx.week}
              weekStart={ctx.weekStart}
              today={ctx.today}
              soFar={ctx.stats.weekSoFar}
              actualLabel={formatDistance(ctx.stats.weeklyActualKm, units)}
              targetLabel={formatDistance(ctx.stats.weeklyTargetKm, units)}
            />
          </Rise>

          <Rise delay={100}>
            <Panel className="p-5 sm:p-6">
              <SectionHeading label="Tomorrow" />
              {tomorrowSessions.length ? (
                <ul className="mt-3 space-y-4">
                  {tomorrowSessions.map((s) => (
                    <li key={s.id}>
                      <SessionRow workout={s} units={units} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 text-[14px] text-ink-secondary">Nothing scheduled.</p>
              )}
            </Panel>
          </Rise>
        </div>
      </div>
    </AppPage>
  );
}
