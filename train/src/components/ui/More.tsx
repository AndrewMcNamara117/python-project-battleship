import type { ReactNode } from 'react';

/**
 * Detail that waits to be asked for. A native disclosure, so it works without
 * JavaScript and its contents stay in the page for search and screen readers.
 */
export function More({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <details className={`im-more ${className ?? ''}`}>
      <summary>{label}</summary>
      <div className="pt-4">{children}</div>
    </details>
  );
}
