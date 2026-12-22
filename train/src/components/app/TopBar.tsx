import Link from 'next/link';
import { IronMilesLogo } from '@/components/brand/IronMilesLogo';
import { Badge } from '@/components/ui/Badge';
import { NavIcon } from './NavIcon';
import { SignOutButton } from './SignOutButton';

export function TopBar({
  name,
  role,
  isDemo,
  unread,
  notifications = 0,
  home = '/app',
}: {
  name: string;
  role: string;
  isDemo: boolean;
  unread: number;
  /** Unread notifications. Shown as a count, never as a bare dot: a coach
   *  deciding whether to stop what they are doing needs to know how many. */
  notifications?: number;
  /** Where the mobile logo goes. A coach tapping it landed in the athlete app. */
  home?: string;
}) {
  const athlete = home === '/app';
  const inbox = athlete ? '/app/notifications' : '/coach/notifications';
  return (
    <header className="sticky top-0 z-50 bg-onyx/90 backdrop-blur-xl">
      <div className="flex min-h-14 items-center justify-between gap-3 px-4 sm:px-5 lg:px-8">
        <Link href={home} className="lg:hidden" aria-label="Iron Miles Training">
          <IronMilesLogo markHeight={20} />
        </Link>

        <p className="hidden min-w-0 truncate text-[15px] font-semibold lg:block">
          {name} <span className="font-normal text-ink-secondary">· {role}</span>
        </p>

        <div className="flex items-center gap-1">
          {isDemo && (
            <span className="mr-1 hidden sm:block">
              <Badge>Demo data</Badge>
            </span>
          )}
          {unread > 0 && (
            <Link href="/app/coach" className="mr-2 hidden sm:block">
              <Badge tone="green">
                {unread} new {unread === 1 ? 'message' : 'messages'}
              </Badge>
            </Link>
          )}
          <Link
            href={inbox}
            aria-label={notifications ? `Notifications, ${notifications} unread` : 'Notifications'}
            // the coach's bottom bar already has Alerts
            className={`relative size-11 items-center justify-center text-ink-secondary hover:text-ink ${athlete ? 'flex' : 'hidden lg:flex'}`}
          >
            <NavIcon name="bell" className="size-6" />
            {notifications > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-mint px-1 text-[12px] font-bold leading-none text-mint-deep">
                {notifications}
              </span>
            )}
          </Link>
          {athlete ? (
            <>
              <Link
                href="/app/profile"
                aria-label="Your profile"
                className="flex size-11 items-center justify-center text-ink-secondary hover:text-ink lg:hidden"
              >
                <NavIcon name="profile" className="size-6" />
              </Link>
              <span className="ml-2 hidden lg:block">
                <SignOutButton />
              </span>
            </>
          ) : (
            <SignOutButton />
          )}
        </div>
      </div>
    </header>
  );
}
