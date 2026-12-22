import type { Metadata } from 'next';
import { AppPage, PageHeader } from '@/components/app/PageHeader';
import { WellbeingSmallMultiples } from '@/components/charts/TrainingCharts';
import { Rise } from '@/components/motion/Rise';
import { Badge } from '@/components/ui/Badge';
import { More } from '@/components/ui/More';
import { Panel, PanelHeader } from '@/components/ui/Panel';
import { loadAthleteContext } from '@/lib/app-data';
import { wellbeingSeries } from '@/lib/domain/analytics';
import { attentionLabel } from '@/lib/domain/checkin-rules';
import { addDays, formatDayMonth, startOfWeek } from '@/lib/domain/dates';
import { CheckInForm } from './CheckInForm';

export const metadata: Metadata = { title: 'Weekly check-in' };

export default async function CheckInPage() {
  const ctx = await loadAthleteContext();

  // you check in on the week that is ending, so Monday–Sunday just gone
  const reviewWeek = startOfWeek(ctx.today);
  const existing = ctx.checkins.find((c) => c.weekStart === reviewWeek) ?? null;
  const history = ctx.checkins.filter((c) => c.weekStart !== reviewWeek).slice(0, 4);


  return (
    <AppPage>
      <PageHeader
        eyebrow={`Week of ${formatDayMonth(reviewWeek)} – ${formatDayMonth(addDays(reviewWeek, 6))}`}
        title="Weekly check-in"
        lead="Two minutes, once a week. Honest beats good."
        action={existing ? <Badge tone="green">Submitted</Badge> : undefined}
      />

      <div className="mt-5 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start">
        <div>
          <CheckInForm weekStart={reviewWeek} existing={existing} />
        </div>

        <div className="space-y-5">
          {history.length > 0 && (
            <Rise delay={100}>
              <Panel className="p-5 sm:p-6">
                <PanelHeader label="Recent check-ins" />
                <ul className="mt-4 space-y-4">
                  {history.map((c) => (
                    <li key={c.id} className="border-b border-line pb-4 last:border-b-0 last:pb-0">
                      <div className="flex items-center justify-between gap-3">
                        <span className="im-mono text-[12px] text-muted">{formatDayMonth(c.weekStart)}</span>
                        <Badge
                          tone={
                            c.attentionLevel === 'attention'
                              ? 'alert'
                              : c.attentionLevel === 'watch'
                                ? 'warn'
                                : 'neutral'
                          }
                        >
                          {attentionLabel(c.attentionLevel)}
                        </Badge>
                      </div>
                      {c.coachResponse && (
                        <p className="mt-2.5 border-l-2 border-green pl-3 text-[12px] leading-relaxed text-white">
                          {c.coachResponse}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </Panel>
            </Rise>
          )}
        </div>
      </div>

      <div className="mt-4">
        {ctx.checkins.length > 1 && (
          <More label="Your trends" className="border-t border-hairline">
            <WellbeingSmallMultiples data={wellbeingSeries(ctx.checkins)} />
          </More>
        )}
        <More label="How this is used" className="border-t border-hairline">
          <p className="max-w-[62ch] text-[14px] leading-relaxed text-ink-secondary">
            Repeated soreness, poor sleep, low motivation, missed sessions or any mention of pain moves your check-in to
            the top of your coach&apos;s list. It never diagnoses anything, and it never replaces seeing someone qualified.
          </p>
        </More>
      </div>
    </AppPage>
  );
}
