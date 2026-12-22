'use client';

import { useTransition } from 'react';
import { signOut } from '@/app/actions/auth';

export function SignOutButton() {
  const [pending, start] = useTransition();

  return (
    <button
      type="button"
      onClick={() => start(() => void signOut())}
      disabled={pending}
      className="min-h-11 whitespace-nowrap px-2 text-[13px] font-semibold text-ink-secondary transition-colors hover:text-ink-body disabled:opacity-50"
    >
      {pending ? 'Leaving…' : 'Sign out'}
    </button>
  );
}
