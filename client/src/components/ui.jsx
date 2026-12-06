// Tiny shared UI pieces so pages look consistent.
import { Link } from 'react-router';
import { Loader2 } from 'lucide-react';
import { cn } from '../lib/utils.js';

// SiteSmith mark: a browser window with a spark (an idea turning into a site).
// Drawn with currentColor so it works on dark and light backgrounds.
export function LogoMark({ className = 'size-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M27 14V9a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v14a4 4 0 0 0 4 4h6" />
      <path d="M5 11h22" />
      <path d="M23 16.5l1.7 3.8 3.8 1.7-3.8 1.7-1.7 3.8-1.7-3.8-3.8-1.7 3.8-1.7z" fill="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function Logo({ className }) {
  return (
    <Link to="/" className={cn('flex items-center gap-2 text-lg font-semibold tracking-tight', className)}>
      <LogoMark className="size-7" />
      <span>SiteSmith AI</span>
    </Link>
  );
}

export function Spinner({ className }) {
  return <Loader2 className={cn('size-4 animate-spin', className)} aria-hidden="true" />;
}

export function FullPageSpinner() {
  return (
    <div className="grid h-full min-h-[50vh] place-items-center">
      <Spinner className="size-8 text-red-400" />
    </div>
  );
}

const VARIANTS = {
  primary: 'bg-red-600 text-white hover:bg-red-500 disabled:bg-red-600/50',
  secondary: 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700 disabled:opacity-50',
  ghost: 'text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-50',
  danger: 'bg-red-600/90 text-white hover:bg-red-500 disabled:opacity-50',
};

export function Button({ variant = 'primary', loading, className, children, ...props }) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed',
        VARIANTS[variant],
        className,
      )}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function StatusBadge({ status, published }) {
  const styles = {
    pending: 'bg-zinc-700/60 text-zinc-300',
    generating: 'bg-amber-500/15 text-amber-300',
    ready: 'bg-emerald-500/15 text-emerald-300',
    error: 'bg-red-500/15 text-red-300',
  };
  const labels = { pending: 'Not built', generating: 'Building…', ready: 'Ready', error: 'Failed' };
  return (
    <span className="flex gap-1.5">
      <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', styles[status])}>{labels[status]}</span>
      {published && <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-300">Live</span>}
    </span>
  );
}
