// Toolbar dropdowns (light theme): version history, publish, and the device size switch.
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Globe, History, Loader2, Monitor, ShieldAlert, ShieldCheck, ShieldX, Smartphone, Tablet, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { cn, publicSiteUrl, timeAgo } from '../../lib/utils.js';

const outlineBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40';

/** Dropdown that closes on outside click or Escape. */
function Popover({ trigger, children, open, setOpen, width = 'w-80' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);

  return (
    <div className="relative" ref={ref}>
      {trigger}
      {open && (
        <div className={cn('absolute right-0 top-full z-40 mt-2 rounded-xl border border-zinc-200 bg-white p-2 text-zinc-900 shadow-lg', width)}>
          {children}
        </div>
      )}
    </div>
  );
}

const SOURCE_LABEL = { ai: 'AI', manual: 'Code edit', restore: 'Restore' };

export function VersionsMenu({ projectId, disabled, onRestored, refreshKey }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState(null);
  const [restoring, setRestoring] = useState(null);

  useEffect(() => {
    if (!open) return;
    setVersions(null);
    api(`/projects/${projectId}/versions`)
      .then((d) => setVersions(d.versions))
      .catch((err) => toast.error(err.message));
  }, [open, projectId, refreshKey]);

  async function restore(v) {
    if (!confirm('Restore this version? Your current code is kept in the history, so you can switch back.')) return;
    setRestoring(v._id);
    try {
      const { project } = await api(`/projects/${projectId}/versions/${v._id}/restore`, { method: 'POST' });
      onRestored(project);
      toast.success('Version restored');
      setOpen(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRestoring(null);
    }
  }

  return (
    <Popover
      open={open}
      setOpen={setOpen}
      trigger={
        <button disabled={disabled} onClick={() => setOpen(!open)} className={outlineBtn} title="Version history">
          <History className="size-3.5" /> <span className="hidden lg:inline">History</span>
        </button>
      }
    >
      <p className="px-2 pb-2 pt-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-400">Version history</p>
      <div className="max-h-80 overflow-y-auto">
        {!versions ? (
          <div className="py-6 text-center">
            <Loader2 className="mx-auto size-4 animate-spin text-zinc-400" />
          </div>
        ) : versions.length === 0 ? (
          <p className="px-2 py-4 text-sm text-zinc-400">No versions yet.</p>
        ) : (
          versions.map((v, i) => (
            <div key={v._id} className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-zinc-50">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-zinc-800">{v.label}</p>
                <p className="text-xs text-zinc-400">
                  {SOURCE_LABEL[v.source]} · {timeAgo(v.createdAt)}
                </p>
              </div>
              {i === 0 ? (
                <span className="text-xs font-medium text-emerald-600">Current</span>
              ) : (
                <button className={outlineBtn} disabled={restoring === v._id} onClick={() => restore(v)}>
                  {restoring === v._id && <Loader2 className="size-3 animate-spin" />} Restore
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </Popover>
  );
}

const SEVERITY_STYLE = {
  high: 'bg-red-50 text-red-700 ring-red-200',
  medium: 'bg-amber-50 text-amber-700 ring-amber-200',
  low: 'bg-zinc-100 text-zinc-600 ring-zinc-200',
};
const SEVERITY_LABEL = { high: 'Blocks publish', medium: 'Warning', low: 'Info' };

/** A short message asking the AI to fix the given findings. */
export function securityFixPrompt(findings) {
  const list = findings
    .slice(0, 6)
    .map((f, i) => `${i + 1}. ${f.file} line ${f.line}: ${f.message} Suggested fix: ${f.fix}`)
    .join('\n');
  return `Fix these security issues found by the automatic security check:\n${list}`;
}

function FindingsList({ findings }) {
  return (
    <ul className="max-h-72 space-y-2 overflow-y-auto">
      {findings.map((f, i) => (
        <li key={i} className="rounded-lg border border-zinc-100 p-2.5">
          <div className="flex items-center gap-2">
            <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1', SEVERITY_STYLE[f.severity])}>{SEVERITY_LABEL[f.severity]}</span>
            <span className="truncate font-mono text-[11px] text-zinc-500">
              {f.file}:{f.line}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-zinc-700">{f.message}</p>
          <p className="mt-1 text-[11px] text-zinc-400">Fix: {f.fix}</p>
        </li>
      ))}
    </ul>
  );
}

/** Shield badge with the automatic security check's result. */
export function SecurityBadge({ security, disabled, onFix }) {
  const [open, setOpen] = useState(false);
  if (!security) return null;
  const { status, counts, findings } = security;
  const Icon = status === 'blocked' ? ShieldX : status === 'warnings' ? ShieldAlert : ShieldCheck;
  const label = status === 'blocked' ? `${counts.high} blocking` : status === 'warnings' ? `${counts.medium} warning${counts.medium > 1 ? 's' : ''}` : 'Secure';
  const tone =
    status === 'blocked'
      ? 'border-red-200 text-red-700 hover:bg-red-50'
      : status === 'warnings'
        ? 'border-amber-200 text-amber-700 hover:bg-amber-50'
        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50';
  const fixable = findings.filter((f) => f.severity !== 'low');

  return (
    <Popover
      open={open}
      setOpen={setOpen}
      width="w-96"
      trigger={
        <button onClick={() => setOpen(!open)} className={cn(outlineBtn, tone)} title="Automatic security check">
          <Icon className="size-3.5" /> <span className="hidden lg:inline">{label}</span>
        </button>
      }
    >
      <div className="p-2">
        <div className="mb-3 flex items-start gap-2">
          <Icon className={cn('mt-0.5 size-5', status === 'blocked' ? 'text-red-600' : status === 'warnings' ? 'text-amber-600' : 'text-emerald-600')} />
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              {status === 'blocked' ? 'Publishing is blocked' : status === 'warnings' ? 'Safe to publish, with warnings' : 'No security issues found'}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Checks for leaked keys, code injection, phishing forms, data sent to other sites, risky packages and more. Runs
              automatically after every change.
            </p>
          </div>
        </div>
        {findings.length > 0 && <FindingsList findings={findings} />}
        {fixable.length > 0 && onFix && (
          <button
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onFix(securityFixPrompt(fixable));
            }}
            className="mt-3 w-full rounded-lg bg-zinc-950 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
          >
            Fix with AI
          </button>
        )}
      </div>
    </Popover>
  );
}

/** Publish button + dialog. */
export function PublishMenu({ project, disabled, onChange, onFix }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const url = publicSiteUrl(project._id);
  const blockers = (project.security?.findings || []).filter((f) => f.severity === 'high');

  async function setPublished(published) {
    setSaving(true);
    try {
      const { project: p } = await api(`/projects/${project._id}/publish`, { method: 'POST', body: { published } });
      onChange(p);
      toast.success(published ? 'Website published successfully!' : 'Site unpublished');
      if (!published) setOpen(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(url);
    toast.success('Public link copied to clipboard!');
  }

  return (
    <Popover
      open={open}
      setOpen={setOpen}
      width="w-96"
      trigger={
        <button disabled={disabled} onClick={() => setOpen(!open)} className={cn(outlineBtn, project.isPublished && 'border-emerald-200 text-emerald-700')}>
          <Globe className="size-3.5" /> <span className="hidden sm:inline">{project.isPublished ? 'Live' : 'Publish'}</span>
        </button>
      }
    >
      <div className="relative p-4">
        <button onClick={() => setOpen(false)} className="absolute right-3 top-3 text-zinc-400 hover:text-zinc-900" aria-label="Close">
          <X className="size-4" />
        </button>
        {project.isPublished ? (
          <>
            <h3 className="text-lg font-medium text-zinc-900">Your site is published</h3>
            <p className="mt-1 text-sm text-zinc-500">Share this link. Saved changes show up on it straight away.</p>
            <label className="mt-5 block text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
              Published link
              <input
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
                className="mt-1.5 w-full border-b border-zinc-200 bg-transparent py-2 text-sm normal-case tracking-normal text-zinc-900 outline-none"
              />
            </label>
            <div className="mt-5 flex gap-2">
              <button onClick={copy} className="flex-1 rounded-lg bg-zinc-950 py-2 text-xs font-medium text-white hover:bg-zinc-800">
                Copy Link
              </button>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="flex-1 rounded-lg border border-zinc-200 py-2 text-center text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Open Site
              </a>
            </div>
            <button
              onClick={() => setPublished(false)}
              disabled={saving}
              className="mt-3 w-full text-center text-xs text-zinc-400 hover:text-red-600 disabled:opacity-50"
            >
              {saving ? 'Unpublishing…' : 'Unpublish'}
            </button>
          </>
        ) : blockers.length > 0 ? (
          <>
            <h3 className="flex items-center gap-2 text-lg font-medium text-zinc-900">
              <ShieldX className="size-5 text-red-600" /> Publishing is blocked
            </h3>
            <p className="mb-3 mt-1 text-sm text-zinc-500">The automatic security check found problems that would put visitors at risk.</p>
            <FindingsList findings={blockers} />
            {onFix ? (
              <button
                onClick={() => {
                  setOpen(false);
                  onFix(securityFixPrompt(blockers));
                }}
                className="mt-4 w-full rounded-lg bg-zinc-950 py-2.5 text-sm font-medium text-white hover:bg-zinc-800"
              >
                Fix with AI
              </button>
            ) : (
              <p className="mt-3 text-xs text-zinc-400">Open the editor to fix these issues.</p>
            )}
          </>
        ) : (
          <>
            <h3 className="text-lg font-medium text-zinc-900">Publish your website</h3>
            <p className="mt-1 text-sm text-zinc-500">Get a public link anyone can open. It also appears in the Community gallery.</p>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
              <ShieldCheck className="size-3.5" /> Passed the automatic security check
              {project.security?.counts?.medium ? ` (${project.security.counts.medium} warning${project.security.counts.medium > 1 ? 's' : ''})` : ''}
            </p>
            <button
              onClick={() => setPublished(true)}
              disabled={saving}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-br from-red-600 to-amber-600 py-2.5 text-sm font-semibold text-white transition hover:scale-[1.02] disabled:opacity-60"
            >
              {saving && <Loader2 className="size-4 animate-spin" />} Publish now
            </button>
          </>
        )}
      </div>
    </Popover>
  );
}

const DEVICE_ICONS = { desktop: Monitor, tablet: Tablet, mobile: Smartphone };

export function DeviceToggle({ device, setDevice }) {
  return (
    <div className="hidden items-center rounded-lg border border-zinc-200 bg-white p-0.5 md:flex" role="group" aria-label="Preview size">
      {Object.entries(DEVICE_ICONS).map(([key, Icon]) => (
        <button
          key={key}
          onClick={() => setDevice(key)}
          aria-pressed={device === key}
          title={key[0].toUpperCase() + key.slice(1)}
          className={cn('rounded-md p-1 transition', device === key ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-400 hover:text-zinc-900')}
        >
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  );
}
