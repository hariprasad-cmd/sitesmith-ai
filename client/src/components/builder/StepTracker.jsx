// The live checklist shown in the chat while the AI works.
import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import { cn } from '../../lib/utils.js';

function StepIcon({ status }) {
  if (status === 'done') return <CheckCircle2 className="size-3.5 text-emerald-500" />;
  if (status === 'active') return <Loader2 className="size-3.5 animate-spin text-zinc-900" />;
  if (status === 'error') return <XCircle className="size-3.5 text-red-500" />;
  return <Circle className="size-3.5 text-zinc-300" />;
}

export default function StepTracker({ steps, detail = {}, thinking }) {
  if (!steps.length) return null;
  return (
    <ol className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50/60 p-2.5" aria-live="polite">
      {steps.map((s) => (
        <li key={s.id} className="flex items-center gap-2 text-[13px]">
          <StepIcon status={s.status} />
          <span className={cn(s.status === 'pending' ? 'text-zinc-400' : 'text-zinc-700', s.status === 'active' && 'font-medium')}>
            {s.label}
          </span>
          {s.status === 'active' && (detail[s.id] || thinking) && (
            <span className="ml-auto text-[11px] tabular-nums text-zinc-400">{detail[s.id] || 'thinking…'}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
