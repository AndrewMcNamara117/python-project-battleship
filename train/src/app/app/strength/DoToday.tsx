'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { rescheduleSession } from '@/app/actions/training';
import { Button } from '@/components/ui/Button';

/** Bring a session from another day this week to today, and open it. */
export function DoToday({ id, name, today }: { id: string; name: string; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="shrink-0 text-right">
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        aria-label={`Do ${name} today`}
        onClick={() =>
          start(async () => {
            const result = await rescheduleSession(id, today);
            if (result.ok) router.push(`/app/strength?session=${encodeURIComponent(id)}`);
            else setError(result.message);
          })
        }
      >
        {pending ? 'Moving…' : 'Do today'}
      </Button>
      {error && (
        <p role="alert" className="mt-2 max-w-[220px] text-[13px] text-status-missed">
          {error}
        </p>
      )}
    </div>
  );
}
