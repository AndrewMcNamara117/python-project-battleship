'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface AthleteTab {
  id: string;
  label: string;
  /** Something in here is waiting for the coach. */
  waiting?: boolean;
  panel: ReactNode;
}

/**
 * One athlete, three questions: what are they doing, is it working, what are
 * they saying. Every panel stays in the page, so a link into one of them
 * (the roster and the emails point at #checkins and #messages) opens the tab
 * that holds it.
 */
export function AthleteTabs({ tabs }: { tabs: AthleteTab[] }) {
  const [open, setOpen] = useState(tabs[0].id);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function follow() {
      const id = window.location.hash.slice(1);
      const target = id ? document.getElementById(id) : null;
      const holder = target?.closest<HTMLElement>('[data-tab]')?.dataset.tab;
      if (!target || !holder || !root.current?.contains(target)) return;
      setOpen(holder);
      // after the panel is shown: a hidden element has nowhere to scroll to
      requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
    }
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = tabs[(tabs.findIndex((t) => t.id === open) + step + tabs.length) % tabs.length];
    setOpen(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  return (
    <div ref={root}>
      <div
        role="tablist"
        aria-label="Athlete"
        onKeyDown={onKey}
        className="sticky top-14 z-20 -mx-4 mt-5 flex border-b border-hairline bg-onyx/95 px-4 backdrop-blur sm:mx-0 sm:px-0"
      >
        {tabs.map((t) => {
          const on = t.id === open;
          return (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => setOpen(t.id)}
              className={`relative min-h-12 flex-1 px-2 text-[15px] font-semibold transition-colors sm:flex-none sm:px-6 ${
                on ? 'text-ink' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {t.label}
              {t.waiting && (
                <>
                  <span aria-hidden className="ml-1.5 inline-block size-2 rounded-full bg-amber align-middle" />
                  <span className="sr-only"> (needs you)</span>
                </>
              )}
              {on && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-mint" />}
            </button>
          );
        })}
      </div>

      {tabs.map((t) => (
        <div
          key={t.id}
          id={`panel-${t.id}`}
          data-tab={t.id}
          role="tabpanel"
          aria-labelledby={`tab-${t.id}`}
          hidden={t.id !== open}
          className="pt-5"
        >
          {t.panel}
        </div>
      ))}
    </div>
  );
}
