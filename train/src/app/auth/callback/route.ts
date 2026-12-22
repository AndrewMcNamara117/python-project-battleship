import { NextResponse } from 'next/server';
import { hasSupabase } from '@/lib/env';
import { createServerSupabase } from '@/lib/supabase/server';

/**
 * Supabase email-confirmation and magic-link callback.
 * Exchanges the one-time code for a session cookie, then sends the athlete on.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const next = url.searchParams.get('next') ?? '/app';
  // a path on this site only: "//evil.com" or "https://evil.com" would
  // resolve off-site and turn a sign-in link into a redirect anywhere
  const safeNext = next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/app';

  const tokenHash = url.searchParams.get('token_hash');

  // A reset link in the token form (README › Password reset). It works on any
  // device; the code form below only opens in the browser that asked for it.
  if (hasSupabase && tokenHash && url.searchParams.get('type') === 'recovery') {
    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash });
    return NextResponse.redirect(new URL(error ? '/forgot?error=link_expired' : '/reset', url.origin));
  }

  if (!hasSupabase || !code) {
    return NextResponse.redirect(new URL('/login', url.origin));
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(new URL(safeNext === '/reset' ? '/forgot?error=link_expired' : '/login?error=link_expired', url.origin));
  }

  // before the onboarding check: someone half set up can still forget a password
  if (safeNext === '/reset') return NextResponse.redirect(new URL('/reset', url.origin));

  // a confirmed account with no onboarding has nothing to show in the hub yet
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('onboarded_at')
      .eq('id', user.id)
      .maybeSingle();
    if (!profile?.onboarded_at) {
      return NextResponse.redirect(new URL('/onboarding', url.origin));
    }
  }

  return NextResponse.redirect(new URL(safeNext, url.origin));
}
