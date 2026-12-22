import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthAltLink, AuthShell } from '@/components/auth/AuthShell';
import { getSession } from '@/lib/auth';
import { ResetForm } from './ResetForm';

export const metadata: Metadata = { title: 'Set a new password', robots: { index: false } };

/** Reached from the emailed link, which has already signed them in. */
export default async function ResetPage() {
  if (!(await getSession())) redirect('/forgot');
  return (
    <AuthShell
      eyebrow="Athlete access"
      title="Set it and go."
      lead="Choose a new password. Any other device signed in to your account will be signed out."
      footer={<AuthAltLink href="/forgot" label="Something wrong?" cta="Ask for a new link" />}
    >
      <ResetForm />
    </AuthShell>
  );
}
