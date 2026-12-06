// Shown while the AI builds a new project: a checklist of the planned files
// with a progress bar.
import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import { cn } from '../../lib/utils.js';

export default function ProgressDashboard({ plan, fileStatus, thinking }) {
  const done = plan.filter((f) => fileStatus[f.path]?.status === 'done').length;
  const percent = plan.length ? Math.round((done / plan.length) * 100) : 0;

  return (
    <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-zinc-50 p-6 md:p-12">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white p-6 md:p-8">
        <h2 className="text-base font-medium text-zinc-800">{plan.length ? 'Building your website…' : 'Planning your site…'}</h2>
        <p className="mt-0.5 text-xs text-zinc-500">
          {plan.length ? 'Writing React components, several at a time' : 'Working out which pages and components it needs'}
        </p>

        {plan.length > 0 ? (
          <>
            <div className="mt-6">
              <div className="mb-2 flex justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <span>Progress</span>
                <span className="tabular-nums">{percent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                <div className="h-full bg-zinc-700 transition-all duration-500 ease-out" style={{ width: `${percent}%` }} />
              </div>
            </div>

            <p className="mt-6 mb-3 text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
              Planned files ({done}/{plan.length})
            </p>
            <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {plan.map((file) => {
                const s = fileStatus[file.path] || {};
                const active = s.status === 'active';
                return (
                  <li
                    key={file.path}
                    className={cn(
                      'flex items-center gap-3 rounded-lg border p-2.5 transition',
                      active ? 'border-zinc-300 bg-zinc-50/50' : 'border-zinc-100 bg-white',
                      !s.status && 'opacity-60',
                    )}
                  >
                    {s.status === 'done' ? (
                      <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                    ) : s.status === 'error' ? (
                      <XCircle className="size-4 shrink-0 text-amber-500" />
                    ) : active ? (
                      <Loader2 className="size-4 shrink-0 animate-spin text-zinc-900" />
                    ) : (
                      <Circle className="size-4 shrink-0 text-zinc-300" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-zinc-700">{file.path}</p>
                      <p className="mt-0.5 truncate text-[10px] text-zinc-400">{file.description}</p>
                    </div>
                    {active && (
                      <span className="animate-pulse rounded bg-zinc-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-zinc-600 tabular-nums">
                        {s.chars ? `${s.chars.toLocaleString()} chars` : thinking ? 'thinking' : 'active'}
                      </span>
                    )}
                    {s.status === 'error' && <span className="text-[10px] text-amber-600">retrying</span>}
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="flex flex-col items-center py-8 text-zinc-400">
            <Loader2 className="mb-3 size-6 animate-spin" />
            <p className="text-xs">{thinking ? 'The model is thinking…' : 'Analysing your request…'}</p>
            <p className="mt-1 text-[11px] text-zinc-400">Free models can take a minute to start.</p>
          </div>
        )}
      </div>
    </div>
  );
}
