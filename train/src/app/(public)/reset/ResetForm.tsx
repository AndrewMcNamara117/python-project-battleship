'use client';

import { useState, useTransition } from 'react';
import { updatePassword, type AuthResult } from '@/app/actions/auth';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';

export function ResetForm() {
  const [result, setResult] = useState<AuthResult | null>(null);
  const [pending, start] = useTransition();

  return (
    <form noValidate action={(fd) => start(async () => setResult(await updatePassword(fd)))} className="space-y-6">
      <Field label="New password" hint="At least 8 characters." required error={result?.fieldErrors?.password}>
        {(p) => <Input name="password" type="password" autoComplete="new-password" {...p} />}
      </Field>
      <Field label="Same again" required error={result?.fieldErrors?.confirm}>
        {(p) => <Input name="confirm" type="password" autoComplete="new-password" {...p} />}
      </Field>
      {result && !result.ok && (
        <p role="alert" className="text-[13px] font-bold leading-relaxed text-alert">
          {result.message}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        {pending ? 'Saving…' : 'Save new password'}
      </Button>
    </form>
  );
}
