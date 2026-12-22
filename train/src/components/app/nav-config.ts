export interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: string;
  group: 'train' | 'progress' | 'club' | 'account';
}

/** A page inside a section, shown as a tab along the top of the section. */
export interface NavPage {
  href: string;
  label: string;
}

/** A top-level destination: one entry in the rail and the bottom bar. */
export interface NavSection extends NavItem {
  pages: NavPage[];
}

/**
 * The athlete app, in six. It was seventeen flat entries, several of them
 * the same idea three times (Dashboard and Today; Endurance, Activities and
 * Record; Club feed, Community and Leaderboard). Every page is still there —
 * each section opens on its first page and lists the rest as tabs — but a
 * runner on day one sees six words, and the phone shows the same six.
 */
export const ATHLETE_SECTIONS: NavSection[] = [
  {
    href: '/app/today', label: 'Today', short: 'Today', icon: 'today', group: 'train',
    pages: [
      { href: '/app/today', label: 'Today' },
      { href: '/app/coach', label: 'Coach' },
    ],
  },
  {
    href: '/app/calendar', label: 'Plan', short: 'Plan', icon: 'calendar', group: 'train',
    pages: [
      { href: '/app/calendar', label: 'Calendar' },
      { href: '/app/training', label: 'Running' },
      { href: '/app/strength', label: 'Strength' },
    ],
  },
  {
    href: '/app/activities', label: 'Runs', short: 'Runs', icon: 'run', group: 'train',
    pages: [
      { href: '/app/activities', label: 'My runs' },
      { href: '/app/record', label: 'Record' },
    ],
  },
  {
    href: '/app/progress', label: 'Progress', short: 'Progress', icon: 'chart', group: 'progress',
    pages: [
      { href: '/app/progress', label: 'Progress' },
      { href: '/app/check-in', label: 'Check-in' },
      { href: '/app/forge', label: 'FORGE' },
    ],
  },
  {
    href: '/app/club', label: 'Club', short: 'Club', icon: 'community', group: 'club',
    pages: [
      { href: '/app/club', label: 'Feed' },
      { href: '/app/community', label: 'Events' },
      { href: '/app/challenges', label: 'Challenges' },
      { href: '/app/segments', label: 'Segments' },
      { href: '/app/leaderboard', label: 'Forge Score' },
    ],
  },
  {
    href: '/app/profile', label: 'You', short: 'You', icon: 'profile', group: 'account',
    pages: [
      { href: '/app/profile', label: 'Profile' },
      { href: '/app/notifications', label: 'Notifications' },
    ],
  },
];

/** The bottom bar. "You" is the person icon in the top corner, where every other app keeps it. */
export const ATHLETE_MOBILE_NAV = ATHLETE_SECTIONS.filter((s) => s.href !== '/app/profile');

export const NAV_GROUPS: { key: NavItem['group']; label: string }[] = [
  { key: 'train', label: 'Train' },
  { key: 'progress', label: 'Progress' },
  { key: 'club', label: 'Club' },
  { key: 'account', label: 'Account' },
];

const COACH_NAV_ITEMS: NavItem[] = [
  { href: '/coach', label: 'Overview', short: 'Home', icon: 'home', group: 'train' },
  { href: '/coach/athletes', label: 'Athletes', short: 'Athletes', icon: 'athletes', group: 'train' },
  { href: '/coach/applications', label: 'Applications', short: 'Intake', icon: 'intake', group: 'train' },
  { href: '/coach/checkins', label: 'Check-ins', short: 'Check-ins', icon: 'checkin', group: 'train' },
  { href: '/coach/messages', label: 'Messages', short: 'Messages', icon: 'coach', group: 'train' },
  { href: '/coach/programs', label: 'Programmes', short: 'Programmes', icon: 'calendar', group: 'progress' },
  { href: '/coach/workouts', label: 'Workout library', short: 'Workouts', icon: 'run', group: 'progress' },
  { href: '/coach/strength', label: 'S&C library', short: 'Strength', icon: 'strength', group: 'progress' },
  { href: '/coach/races', label: 'Race calendar', short: 'Races', icon: 'board', group: 'club' },
  { href: '/coach/analytics', label: 'Analytics', short: 'Analytics', icon: 'chart', group: 'club' },
  { href: '/coach/segments', label: 'Segments', short: 'Segments', icon: 'segment', group: 'club' },
  { href: '/coach/challenges', label: 'Challenges', short: 'Challenges', icon: 'flag', group: 'club' },
  { href: '/coach/notifications', label: 'Notifications', short: 'Alerts', icon: 'bell', group: 'account' },
];

export const COACH_NAV = COACH_NAV_ITEMS;

/**
 * The coach's five, for a phone.
 *
 * Coaches were being given the athlete's bottom bar — Today, Plan, Progress,
 * FORGE, You — every one of which redirects them back out of the coach app.
 * On a phone that made the notification centre unreachable, which is the one
 * place a coach reads an alert.
 */
const coachByHref = (href: string) => COACH_NAV_ITEMS.find((n) => n.href === href) as NavItem;

export const COACH_MOBILE_NAV: NavItem[] = [
  coachByHref('/coach'),
  coachByHref('/coach/athletes'),
  coachByHref('/coach/checkins'),
  coachByHref('/coach/messages'),
  coachByHref('/coach/notifications'),
];
