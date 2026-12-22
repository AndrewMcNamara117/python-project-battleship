import type { Metadata } from 'next';
import { AuthAltLink, AuthShell } from '@/components/auth/AuthShell';
import { ForgotForm } from './ForgotForm';

export const metadata: Metadata = {
  title: 'Forgotten password',
  description: 'Get a link to set a new Iron Miles Training password.',
};

export default async function ForgotPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <AuthShell
      eyebrow="Athlete access"
      title="New password."
      lead="Enter the email you train with and we will send you a link to set a new one."
      footer={<AuthAltLink href="/login" label="Remembered it?" cta="Log in" />}
    >
      {error === 'link_expired' && (
        <p role="status" className="mb-6 border-l-2 border-mint pl-4 text-[13px] leading-relaxed text-ink-body">
          That link did not work. It may have expired, or been opened in a different browser from the one you asked
          in. Ask for a new one here.
        </p>
      )}
      <ForgotForm />
    </AuthShell>
  );
}
