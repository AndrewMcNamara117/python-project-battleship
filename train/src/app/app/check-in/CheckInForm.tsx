'use client';

import { useState, useTransition } from 'react';
import { submitCheckIn, type Result } from '@/app/actions/training';
import { Button } from '@/components/ui/Button';
import { Field, ScaleInput, Textarea } from '@/components/ui/Field';
import { More } from '@/components/ui/More';
import { Panel } from '@/components/ui/Panel';
import { CHECKIN_SCALES } from '@/lib/domain/checkin-rules';
import type { CheckIn, CheckInScores } from '@/lib/domain/types';

type Words = 'wentWell' | 'feltDifficult' | 'painOrNiggles' | 'affectingTraining' | 'confidenceNextWeek' | 'forCoach';

type Question = { name: Words; label: string; placeholder: string };

/** The two worth asking everyone, every week. Pain comes first: it decides who the coach reads first. */
const ASK: Question[] = [
  { name: 'painOrNiggles', label: 'Any pain or niggles?', placeholder: 'Where, and is it getting better or worse?' },
  { name: 'forCoach', label: 'Anything your coach should know?', placeholder: '' },
];

const OPTIONAL: Question[] = [
  { name: 'wentWell', label: 'What went well?', placeholder: '' },
  { name: 'feltDifficult', label: 'What felt difficult?', placeholder: '' },
  { name: 'affectingTraining', label: 'Anything affecting training?', placeholder: 'Work, sleep, travel, illness, life.' },
  { name: 'confidenceNextWeek', label: 'How do you feel about next week?', placeholder: '' },
];

const DEFAULTS: CheckInScores = {
  fatigue: 5,
  sleep: 6,
  soreness: 4,
  stress: 4,
  motivation: 7,
  confidence: 7,
  trainingDifficulty: 6,
};

export function CheckInForm({
  weekStart,
  existing,
}: {
  weekStart: string;
  existing: Pick<CheckIn, 'scores' | Words> | null;
}) {
  const [scores, setScores] = useState<CheckInScores>(existing?.scores ?? DEFAULTS);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();

  // starts from what they already said: an empty box here used to blank it
  const ask = (q: Question) => (
    <Field key={q.name} label={q.label}>
      {(p) => <Textarea name={q.name} rows={2} placeholder={q.placeholder} defaultValue={existing?.[q.name] ?? ''} {...p} />}
    </Field>
  );

  if (result?.ok) {
    const urgent = result.message.includes('doctor');
    return (
      <Panel className={`p-8 sm:p-10 ${urgent ? 'border-alert/45 bg-alert/6' : ''}`} edge={!urgent}>
        <p className={`im-eyebrow ${urgent ? 'text-alert' : ''}`}>
          {urgent ? 'Please read this' : 'Submitted'}
        </p>
        <p className="mt-5 max-w-[54ch] text-[15px] leading-relaxed text-white">{result.message}</p>
      </Panel>
    );
  }

  return (
    <form
      noValidate
      action={(fd) => {
        fd.set('weekStart', weekStart);
        for (const [k, v] of Object.entries(scores)) fd.set(k, String(v));
        start(async () => setResult(await submitCheckIn(fd)));
      }}
      className="space-y-4"
    >
      <Panel className="space-y-6 p-5 sm:p-8">
        {CHECKIN_SCALES.map((scale) => (
          <div key={scale.key}>
            <p className="mb-2 flex items-baseline justify-between gap-4">
              <span className="text-[16px] font-semibold text-ink">{scale.label}</span>
              <span className="text-[13px] text-ink-secondary">
                1 {scale.low.toLowerCase()}, 10 {scale.high.toLowerCase()}
              </span>
            </p>
            <ScaleInput
              value={scores[scale.key]}
              onChange={(v) => setScores((s) => ({ ...s, [scale.key]: v }))}
              lowLabel={scale.low}
              highLabel={scale.high}
              ariaLabel={scale.label}
              compact
            />
          </div>
        ))}
      </Panel>

      <Panel className="space-y-5 px-5 pb-1.5 pt-5 sm:px-8 sm:pt-8">
        {ASK.map(ask)}
        {/* closed boxes are still sent, so nothing typed is lost by folding it away */}
        <More label="Add more (optional)" className="border-t border-hairline">
          <div className="space-y-5 pb-4">{OPTIONAL.map(ask)}</div>
        </More>
      </Panel>

      {result && !result.ok && (
        <p role="alert" className="text-[13px] font-bold text-alert">
          {result.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={pending}>
          {pending ? 'Sending…' : existing ? 'Update check-in' : 'Submit check-in'}
        </Button>
        <p className="max-w-[42ch] text-[11px] leading-relaxed text-muted-2">
          Only you and your coach see this.
        </p>
      </div>
    </form>
  );
}
