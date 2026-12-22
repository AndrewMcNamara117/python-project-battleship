'use client';

import { useState, useTransition } from 'react';
import { requestPasswordReset, type AuthResult } from '@/app/actions/auth';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';

export function ForgotForm() {
  const [result, setResult] = useState<AuthResult | null>(null);
  const [pending, start] = useTransition();

  if (result?.ok) {
    return (
      <p role="status" className="text-[15px] leading-relaxed text-ink-body">
        {result.message}
      </p>
    );
  }

  return (
    <form
      noValidate
      action={(fd) => start(async () => setResult(await requestPasswordReset(fd)))}
      className="space-y-6"
    >
      <Field label="Email" required error={result?.fieldErrors?.email}>
        {(p) => <Input name="email" type="email" autoComplete="email" {...p} />}
      </Field>
      {result && (
        <p role="alert" className="text-[13px] font-bold leading-relaxed text-alert">
          {result.message}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? 'Sending…' : 'Send reset link'}
      </Button>
    </form>
  );
}
