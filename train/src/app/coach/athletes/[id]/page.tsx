import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppPage, PageHeader } from '@/components/app/PageHeader';
import { StatCard } from '@/components/app/StatCard';
import { WorkoutRow } from '@/components/app/WorkoutCard';
import {
  HeartRateChart,
  LongRunChart,
  MileageChart,
  PaceChart,
  WellbeingSmallMultiples,
} from '@/components/charts/TrainingCharts';
import { Reveal, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Badge } from '@/components/ui/Badge';
import { More } from '@/components/ui/More';
import { Panel, PanelHeader } from '@/components/ui/Panel';
import { requireCoach } from '@/lib/auth';
import { getRepo } from '@/lib/data';
import {
  adherence,
  buildWeekBuckets,
  consistency,
  wellbeingSeries,
} from '@/lib/domain/analytics';
import { attentionLabel } from '@/lib/domain/checkin-rules';
import { addDays, daysBetween, endOfWeek, formatDate, formatDayMonth, startOfWeek, toISODate, WEEKDAY_LABELS, weekDates } from '@/lib/domain/dates';
import { totalScore } from '@/lib/domain/forge-score';
import { EVENT_TYPE_LABELS } from '@/lib/domain/types';
import { CoachNoteForm, CheckInResponder } from './CoachControls';
import { SessionEditor } from './SessionEditor';
import { SaveAsTemplate } from '@/components/programme/SaveAsTemplate';
import { WeekAdaptation } from '@/components/adaptation/WeekAdaptation';
import { ReplyToAthlete } from '@/components/roster/ReplyToAthlete';
import { waitedFor } from '@/lib/domain/roster';
import { CoachingContextControl } from './PhaseControl';
import { AthleteContext } from '@/components/forge/AthleteContext';
import { ActivityList } from '@/components/activity/ActivityList';
import { TrainingLoad } from '@/components/charts/TrainingLoad';
import { LiftLog } from '@/components/strength/LiftLog';
import { PersonalRecords } from '@/components/activity/Records';
import { athleteLoad } from '@/lib/activity/training-load';

export const metadata: Metadata = { title: 'Athlete' };

export default async function AthleteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireCoach();
  const repo = await getRepo();

  // RLS returns nothing for an athlete this coach is not linked to
  const roster = await repo.listAthletesForCoach(session.userId);
  const profile = roster.find((p) => p.id === id);
  if (!profile) notFound();

  const today = toISODate(new Date());
  const weekStart = startOfWeek(today);
  const weekEnd = endOfWeek(today);
  const from = addDays(weekStart, -7 * 19);

  const [goal, program, scheduled, completed, strength, checkins, notes, forgeEvents, messages, activities] =
    await Promise.all([
      repo.getPrimaryGoal(id),
      repo.getProgram(id),
      repo.listScheduled(id, from, addDays(weekEnd, 21)),
      repo.listCompleted(id, from, weekEnd),
      repo.listStrengthSessions(id, from, weekEnd),
      repo.listCheckIns(id, 16),
      repo.listCoachNotes(id, 'coach'),
      repo.listForgeEvents(id),
      repo.listMessages(id),
      repo.listActivities(id, 200),
    ]);
  const load = athleteLoad({ completed, strength, activities, maxHr: profile.maxHeartRate, today });

  // the last few gym sessions with what was lifted, and the names to read them by
  const gym = strength
    .filter((s) => s.logs.some((l) => l.completed))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4);
  const lifted = [...new Set(gym.flatMap((s) => s.logs.map((l) => l.exerciseId)))].filter(Boolean);
  const liftNames = Object.fromEntries(
    (await Promise.all(lifted.map((x) => repo.getStrengthExercise(x).catch(() => null)))).flatMap((e) => (e ? [[e.id, e.name]] : [])),
  );

  // Who is waiting, by the same rule the roster and migration 0020 use: the
  // athlete is waiting when the last human message in the thread is theirs.
  const now = new Date().toISOString();
  const human = messages.filter((m) => m.authorKind === 'human');
  const lastCoachAt = human
    .filter((m) => m.senderId !== id)
    .reduce<string | null>((latest, m) => (!latest || m.createdAt > latest ? m.createdAt : latest), null);
  const unanswered = human
    .filter((m) => m.senderId === id && (!lastCoachAt || m.createdAt > lastCoachAt))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const waiting = unanswered.length
    ? {
        waitingSince: unanswered[0].createdAt,
        unanswered: unanswered.length,
        latest: unanswered[unanswered.length - 1].body,
      }
    : null;

  const race = goal?.raceId ? await repo.getRace(goal.raceId) : null;

  // what saving this programme as a template would produce, read before the
  // coach is offered the action at all
  const extraction = program ? await repo.previewProgrammeExtraction(program.id) : null;

  // the week the coach would actually be adapting: the one containing today,
  // or the next one if the programme has not started
  const blocks = program ? await repo.listBlocks(program.id) : [];
  const allWeeks = blocks.flatMap((b) => b.weeks);
  const currentWeek =
    allWeeks.find((w) => today >= w.startDate && today < addDays(w.startDate, 7)) ??
    allWeeks.find((w) => w.startDate > today) ??
    null;
  const [weekSessions, checkInContext] = currentWeek
    ? await Promise.all([
        repo.getWeekAdaptationContext(currentWeek.id),
        repo.getCheckInContext(id),
      ])
    : [[], null];
  const buckets = buildWeekBuckets(scheduled, completed, strength, 12, today);
  const week = scheduled.filter((w) => w.date >= weekStart && w.date <= weekEnd);
  const blockAdherence = adherence(scheduled, addDays(weekStart, -7 * 11), weekEnd, today);
  const latestCheckIn = checkins[0] ?? null;
  const daysToRace = race ? daysBetween(today, race.date) : goal ? daysBetween(today, goal.targetDate) : null;
  const days = weekDates(weekStart);

  return (
    <AppPage>
      <PageHeader
        eyebrow={race?.name ?? (goal ? EVENT_TYPE_LABELS[goal.eventType] : 'No goal set')}
        title={profile.fullName}
        lead={
          program
            ? `${program.name} · ${formatDate(program.startDate, { day: 'numeric', month: 'short', year: 'numeric' })} → ${formatDate(program.endDate, { day: 'numeric', month: 'short', year: 'numeric' })}`
            : 'No active programme.'
        }
        action={
          <div className="flex flex-wrap gap-2">
            {daysToRace != null && <Badge tone="green">{daysToRace} days to race</Badge>}
            {latestCheckIn && (
              <Badge
                tone={
                  latestCheckIn.attentionLevel === 'attention'
                    ? 'alert'
                    : latestCheckIn.attentionLevel === 'watch'
                      ? 'warn'
                      : 'neutral'
                }
              >
                {attentionLabel(latestCheckIn.attentionLevel)}
              </Badge>
            )}
          </div>
        }
      />

      {/* Below lg the two columns stack into one long page: the athlete's
          check-in, notes and messages sat ten thousand pixels down, under the
          charts. A row of jumps keeps every part one tap away. */}
      <nav
        aria-label="On this page"
        className="sticky top-14 z-20 -mx-4 mt-6 flex gap-1 overflow-x-auto border-b border-line bg-onyx/95 px-4 sm:-mx-5 sm:px-5 py-2 backdrop-blur lg:hidden"
      >
        {[
          ['#week', 'Week'],
          ['#sessions', 'Sessions'],
          ['#data', 'Data'],
          ...(latestCheckIn ? [['#checkins', 'Check-in']] : []),
          ['#notes', 'Notes'],
          ['#messages', 'Messages'],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="im-micro shrink-0 rounded-xs px-3 py-2 text-muted transition-colors hover:text-white focus-visible:text-white"
          >
            {label}
          </a>
        ))}
      </nav>

      <RevealGroup className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        <RevealItem>
          <StatCard
            label="Block adherence"
            value={blockAdherence.pct}
            suffix="%"
            meter={blockAdherence.pct / 100}
            note={`${blockAdherence.completed} of ${blockAdherence.prescribed} sessions.`}
          />
        </RevealItem>
        <RevealItem>
          <StatCard label="Consistency" value={consistency(buckets)} suffix="%" meter={consistency(buckets) / 100} />
        </RevealItem>
        <RevealItem>
          <StatCard
            label="Load ratio"
            value={load.ratio ?? 0}
            decimals={2}
            note={load.ratio == null ? 'Needs four weeks of scored sessions.' : 'This week against the last four.'}
          />
        </RevealItem>
        <RevealItem>
          <StatCard label="Forge Score" value={totalScore(forgeEvents)} />
        </RevealItem>
      </RevealGroup>

      <div className="mt-6 grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 space-y-5">
          <Reveal>
            <span id="week" className="block scroll-mt-28" />
            <Panel className="p-6 sm:p-8">
              <PanelHeader label="This week" />
              {/* a day per row: a seven-column grid needed 700px in a column
                  half that wide, so it scrolled sideways and cut every name */}
              <ul className="mt-5 divide-y divide-line">
                {days.map((d, i) => {
                  const sessions = week.filter((w) => w.date === d);
                  return (
                    <li key={d} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-4 py-3">
                      <span className="flex items-baseline gap-2 pt-0.5">
                        <span className={`im-micro ${d === today ? 'text-green' : ''}`}>{WEEKDAY_LABELS[i]}</span>
                        <span className="im-mono text-[10px] text-muted-2">{d.slice(8)}</span>
                      </span>
                      {sessions.length ? (
                        <ul className="space-y-2.5">
                          {sessions.map((w) => (
                            <li key={w.id}>
                              <WorkoutRow workout={w} units={profile.units} />
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="pt-0.5 text-[12px] text-muted-2">Nothing scheduled</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          </Reveal>

          <Reveal delay={0.05}>
            <span id="sessions" className="block scroll-mt-28" />
            <Panel className="px-5 py-1.5">
            <More label="Edit sessions">
            <SessionEditor
              athleteId={id}
              sessions={scheduled
                .filter((w) => w.date >= addDays(today, -7))
                .slice(0, 24)}
            />
            </More>
            </Panel>
            {extraction && <SaveAsTemplate preview={extraction} athleteId={id} />}
          </Reveal>

          {currentWeek && weekSessions.length > 0 && (
            <Reveal delay={0.055}>
              <WeekAdaptation
                athleteId={id}
                weekStart={currentWeek.startDate}
                weekNo={currentWeek.programWeekNo}
                sessions={weekSessions}
                checkIn={checkInContext}
                programmeEnd={program!.endDate}
              />
            </Reveal>
          )}

          <Reveal delay={0.06}>
            <span id="data" className="block scroll-mt-28" />
            <Panel className="p-6 sm:p-8">
              <MileageChart data={buckets} />
            </Panel>
          </Reveal>

          <More label="Long run, pace and heart rate">
          <div className="grid min-w-0 gap-5 lg:grid-cols-2">
            <Reveal delay={0.08}>
              <Panel className="h-full p-6 sm:p-8">
                <LongRunChart data={buckets} height={180} />
              </Panel>
            </Reveal>
            <Reveal delay={0.1}>
              <Panel className="h-full p-6 sm:p-8">
                <PaceChart data={buckets} height={180} />
              </Panel>
            </Reveal>
            <Reveal delay={0.12}>
              <Panel className="h-full p-6 sm:p-8">
                <HeartRateChart data={buckets} height={180} />
              </Panel>
            </Reveal>
            <Reveal delay={0.14}>
              <Panel className="h-full p-6 sm:p-8">
                <PanelHeader label="Recent sessions" />
                <ul className="mt-5 space-y-3">
                  {completed.slice(0, 6).map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-4 border-b border-line pb-3 last:border-b-0">
                      <span className="im-mono text-[11px] text-muted-2">{formatDayMonth(c.date)}</span>
                      <span className="im-mono text-[12px]">
                        {c.actualDistanceKm ?? '—'} km · RPE {c.rpe ?? '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </Reveal>
          </div>
          </More>

          <div className="grid min-w-0 gap-6">
            <Reveal delay={0.145}>
              <TrainingLoad load={load} audience="coach" />
            </Reveal>
            <Reveal delay={0.148}>
              <PersonalRecords
                activities={activities}
                units={profile.units}
                hrefFor={(a) => `/coach/athletes/${id}/activities/${a}`}
              />
            </Reveal>
          </div>

          <Reveal delay={0.149}>
            <LiftLog sessions={gym} names={liftNames} />
          </Reveal>

          <Reveal delay={0.15}>
            <Panel className="p-6 sm:p-8">
              <PanelHeader label="From the watch" />
              {activities.length ? (
                <div className="mt-5">
                  <ActivityList
                    activities={activities.slice(0, 8)}
                    units={profile.units}
                    hrefFor={(a) => `/coach/athletes/${id}/activities/${a.id}`}
                  />
                </div>
              ) : (
                <p className="mt-4 text-[13px] text-ink-secondary">
                  No watch files imported yet. Their manual logs are above.
                </p>
              )}
            </Panel>
          </Reveal>

          <Reveal delay={0.16}>
            <Panel className="p-6 sm:p-8">
              <PanelHeader label="Wellbeing trend" />
              <div className="mt-8">
                <WellbeingSmallMultiples data={wellbeingSeries(checkins)} />
              </div>
            </Panel>
          </Reveal>
        </div>

        <div className="min-w-0 space-y-5">
          <Reveal delay={0.02}>
            <AthleteContext
              profile={profile}
              units={profile.units}
              control={
                <CoachingContextControl
                  athleteId={id}
                  phase={profile.trainingPhase}
                  experience={profile.experienceLevel}
                />
              }
            />
          </Reveal>

          <Reveal delay={0.04}>
            <Panel className="p-6">
              <PanelHeader label="Goal" />
              {goal ? (
                <>
                  <p className="mt-4 text-[15px] font-bold">{race?.name ?? EVENT_TYPE_LABELS[goal.eventType]}</p>
                  <p className="im-mono mt-2 text-[12px] text-muted">
                    {formatDayMonth(goal.targetDate)} · {goal.outcome}
                  </p>
                  {goal.why && (
                    <blockquote className="mt-4 border-l-2 border-green pl-4 text-[13px] leading-relaxed text-white">
                      {goal.why}
                    </blockquote>
                  )}
                </>
              ) : (
                <p className="mt-4 text-[14px] text-muted">No goal recorded.</p>
              )}
            </Panel>
          </Reveal>

          {latestCheckIn && (
            <Reveal delay={0.08}>
              {/* the roster and the check-in emails link here */}
              <span id="checkins" className="block scroll-mt-28" />
              <Panel className="p-6" edge={latestCheckIn.attentionLevel !== 'none'}>
                <PanelHeader
                  label={`Check-in · ${formatDayMonth(latestCheckIn.weekStart)}`}
                  action={
                    <Badge
                      tone={
                        latestCheckIn.attentionLevel === 'attention'
                          ? 'alert'
                          : latestCheckIn.attentionLevel === 'watch'
                            ? 'warn'
                            : 'neutral'
                      }
                    >
                      {attentionLabel(latestCheckIn.attentionLevel)}
                    </Badge>
                  }
                />

                <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-3">
                  {Object.entries(latestCheckIn.scores).map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between gap-3">
                      <dt className="text-[11px] uppercase tracking-[0.1em] text-muted-2">
                        {k.replace(/([A-Z])/g, ' $1')}
                      </dt>
                      <dd className="im-mono text-[13px] font-bold">{v}</dd>
                    </div>
                  ))}
                </dl>

                {latestCheckIn.attentionReasons.length > 0 && (
                  <ul className="mt-5 space-y-1.5 border-t border-line pt-4">
                    {latestCheckIn.attentionReasons.map((r) => (
                      <li key={r} className="text-[12px] leading-relaxed text-warn">
                        {r}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-5 space-y-3.5 border-t border-line pt-4">
                  {[
                    ['Went well', latestCheckIn.wentWell],
                    ['Felt difficult', latestCheckIn.feltDifficult],
                    ['Pain or niggles', latestCheckIn.painOrNiggles],
                    ['For you', latestCheckIn.forCoach],
                  ]
                    .filter(([, v]) => v)
                    .map(([label, value]) => (
                      <div key={label}>
                        <p className="im-micro">{label}</p>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-white">{value}</p>
                      </div>
                    ))}
                </div>

                <div className="mt-6 border-t border-line pt-5">
                  <CheckInResponder
                    checkInId={latestCheckIn.id}
                    athleteId={id}
                    existing={latestCheckIn.coachResponse}
                  />
                </div>
              </Panel>
            </Reveal>
          )}

          <Reveal delay={0.12}>
            <span id="notes" className="block scroll-mt-28" />
            <Panel className="p-6">
              <PanelHeader label="Coach notes" />
              <ul className="mt-5 space-y-4">
                {notes.map((n) => (
                  <li key={n.id} className="border-b border-line pb-4 last:border-b-0 last:pb-0">
                    <div className="flex items-center justify-between gap-3">
                      <span className="im-mono text-[11px] text-muted-2">
                        {formatDayMonth(n.createdAt.slice(0, 10))}
                      </span>
                      <Badge tone={n.visibility === 'shared' ? 'green' : 'neutral'}>
                        {n.visibility === 'shared' ? 'Shared' : 'Private'}
                      </Badge>
                    </div>
                    <p className="mt-2.5 text-[13px] leading-relaxed text-white">{n.body}</p>
                  </li>
                ))}
                {!notes.length && <p className="text-[13px] text-muted">No notes yet.</p>}
              </ul>
              <div className="mt-6 border-t border-line pt-5">
                <CoachNoteForm athleteId={id} />
              </div>
            </Panel>
          </Reveal>

          <Reveal delay={0.16}>
            {/* the anchor the waiting-reply signal points at */}
            <div id="messages" className="scroll-mt-24">
            <Panel className="p-6">
              <PanelHeader label="Recent messages" />
              <ul className="mt-5 space-y-3.5">
                {messages.slice(-4).map((m) => (
                  <li key={m.id}>
                    <p className="im-micro">{m.senderId === id ? profile.fullName : 'You'}</p>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{m.body}</p>
                  </li>
                ))}
                {!messages.length && <p className="text-[13px] text-muted">No messages.</p>}
              </ul>

              {/* Reading a message on this page and having nowhere to answer it
                  was the whole reason a coach ended up back at the list. */}
              {waiting && (
                <ReplyToAthlete
                  athleteId={id}
                  athleteName={profile.fullName}
                  waited={waitedFor(waiting.waitingSince, now)}
                  latest={waiting.latest}
                  unanswered={waiting.unanswered}
                />
              )}
            </Panel>
            </div>
          </Reveal>
        </div>
      </div>
    </AppPage>
  );
}
