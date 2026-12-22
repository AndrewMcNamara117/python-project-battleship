'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CountUp } from '@/components/motion/CountUp';
import { Button } from '@/components/ui/Button';
import { SharePicture } from './SharePicture';
import { formatDayMonth, WEEKDAY_FULL, weekdayIndex } from '@/lib/domain/dates';
import { headline, type Reward } from '@/lib/domain/reward';
import { shareContent, type FinishStat } from '@/lib/share/card';

const SPARKS = Array.from({ length: 16 }, (_, i) => ({
  angle: `${i * 22.5 + (i % 3) * 5}deg`,
  far: `${88 + (i % 4) * 16}px`,
  delay: `${420 + (i % 5) * 35}ms`,
}));

/**
 * SESSION COMPLETE — the moment the work is done.
 *
 * Shown once, after the save has gone through, so everything on it is true. A
 * hammer-strike of sparks, the points earned, the week filling up, and then it
 * sends them off to recover rather than back in for more.
 */
export function SessionComplete({
  session,
  reward,
  stats,
  newBests = [],
  onClose,
}: {
  /** The session's name, for the share picture. */
  session: string;
  reward: Reward;
  stats: FinishStat[];
  newBests?: { name: string; value: string }[];
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const [sharing, setSharing] = useState(false);
  const title = headline(reward, newBests.length);
  // fixed when the screen opens, so the picture is drawn once and not on every render
  const [picture] = useState(() =>
    shareContent({ session, headline: title, stats, newBests, weeks: reward.streakWeeks }),
  );

  useEffect(() => {
    done.current?.focus();
    navigator.vibrate?.([30, 60, 30, 60, 80]);
    const page = document.documentElement.style;
    const was = page.overflow;
    page.overflow = 'hidden';
    return () => {
      page.overflow = was;
    };
  }, []);

  /** Keep focus on this screen: the page behind it is covered. */
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (sharing) setSharing(false);
      else onClose();
    }
    if (e.key !== 'Tab') return;
    const controls = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    const at = controls.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    controls[(at + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
  }

  const { week } = reward;
  // a week of dots reads at a glance; a very full week is said in words alone
  const dots = week.planned > 0 && week.planned <= 10;

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={sharing ? 'Share your session' : title}
      onKeyDown={onKey}
      className="im-app im-celebrate fixed inset-0 z-100 overflow-y-auto bg-onyx"
    >
      {sharing ? (
        <SharePicture content={picture} onBack={() => setSharing(false)} />
      ) : (
      <div className="mx-auto flex min-h-full max-w-[440px] flex-col justify-center px-5 py-10 text-center">
        <div className="relative mx-auto size-32" aria-hidden>
          {SPARKS.map((s) => (
            <span
              key={s.angle}
              className="im-spark"
              style={{ '--angle': s.angle, '--far': s.far, animationDelay: s.delay } as React.CSSProperties}
            />
          ))}
          <svg viewBox="0 0 120 120" fill="none" className="im-strike relative size-full">
            <circle cx="60" cy="60" r="54" pathLength={1} className="im-ring" />
            <path d="M38 62l15 15 30-33" pathLength={1} className="im-tick" />
          </svg>
        </div>

        <h2 className="im-display mt-7 text-[1.9rem] text-ink">
          {title}
        </h2>
        {reward.points > 0 && (
          <p className="mt-2 text-[20px] font-bold text-mint">
            <CountUp from={0} to={reward.points} prefix="+" suffix=" Forge points" duration={1.1} />
          </p>
        )}

        {stats.length > 0 && (
          <dl className="mt-7 flex justify-center gap-8">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse">
                <dt className="mt-0.5 text-[14px] text-ink-secondary">{s.label}</dt>
                <dd className="im-mono text-[22px] font-bold text-ink">{s.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {newBests.length > 0 && (
          <ul className="mt-6 space-y-1 text-[15px] text-ink-body">
            {newBests.slice(0, 3).map((b) => (
              <li key={b.name}>
                {b.name}: {b.value}
              </li>
            ))}
          </ul>
        )}

        {week.planned > 0 && (
          <div className="mt-7 rounded-md bg-charcoal px-5 py-4">
            {dots && (
              <div className="mb-3 flex justify-center gap-2" aria-hidden>
                {Array.from({ length: week.planned }, (_, i) => (
                  <span
                    key={i}
                    className={`size-4 rounded-full ${
                      i < week.done ? 'bg-mint' : 'bg-steel'
                    } ${i === week.done - 1 ? 'im-pop' : ''}`}
                  />
                ))}
              </div>
            )}
            <p className="text-[15px] text-ink-body">
              {week.done} of {week.planned} sessions this week
            </p>
            {reward.streakWeeks > 1 && (
              <p className="mt-0.5 text-[14px] text-ink-secondary">{reward.streakWeeks} weeks in a row</p>
            )}
          </div>
        )}

        <p className="mt-6 text-[15px] leading-relaxed text-ink-secondary">
          Now recover.
          {reward.next &&
            ` Next up: ${reward.next.name}, ${WEEKDAY_FULL[weekdayIndex(reward.next.date)]} ${formatDayMonth(reward.next.date)}.`}
        </p>

        <div className="mt-6 space-y-3">
          <Button ref={done} size="lg" className="w-full" onClick={onClose}>
            Done
          </Button>
          <Button variant="ghost" size="lg" className="w-full" onClick={() => setSharing(true)}>
            Share it
          </Button>
        </div>
      </div>
      )}
    </div>,
    document.body,
  );
}
