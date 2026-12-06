// Top bar of the builder:
// back, logo, name, version badge on the left; small outline buttons on the right.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Code2, Download, ExternalLink, Eye, Loader2, Save, Undo2 } from 'lucide-react';
import { api } from '../../api/client.js';
import { LogoMark } from '../ui.jsx';
import { DeviceToggle, PublishMenu, SecurityBadge, VersionsMenu } from './Menus.jsx';
import { cn } from '../../lib/utils.js';

export const outlineBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40';

function ProjectName({ project, onRename }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(project.name);
  useEffect(() => setValue(project.name), [project.name]);

  async function commit() {
    setEditing(false);
    const name = value.trim();
    if (!name || name === project.name) return setValue(project.name);
    try {
      const { project: p } = await api(`/projects/${project._id}`, { method: 'PATCH', body: { name } });
      onRename(p.name);
    } catch (err) {
      toast.error(err.message);
      setValue(project.name);
    }
  }

  if (editing) {
    return (
      <input
        autoFocus
        value={value}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setValue(project.name);
            setEditing(false);
          }
        }}
        aria-label="Project name"
        className="w-44 rounded-md border border-zinc-300 px-2 py-0.5 text-sm font-semibold outline-none focus:border-zinc-900"
      />
    );
  }
  return (
    <button
      onClick={() => setEditing(true)}
      title="Rename"
      className="max-w-38 truncate rounded-md px-1 text-sm font-semibold hover:bg-zinc-100 md:max-w-56"
    >
      {project.name}
    </button>
  );
}

export default function BuilderHeader({
  project,
  aiMode,
  canUse,
  showCode,
  onToggleCode,
  device,
  setDevice,
  dirty,
  saving,
  onSave,
  onDiscard,
  versionsKey,
  onRestored,
  onRename,
  onPublishChange,
  onSecurityFix,
  onExport,
  onBack,
  onLogout,
}) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3">
      <div className="flex min-w-0 items-center gap-2">
        <button onClick={onBack} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950" aria-label="Back to projects">
          <ArrowLeft className="size-4" />
        </button>
        <LogoMark className="size-5 shrink-0 text-zinc-900" />
        <ProjectName project={project} onRename={onRename} />
        {project.version > 0 && (
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">v{project.version}</span>
        )}
        {aiMode === 'mock' && (
          <span className="hidden rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 lg:inline" title="Add OPENROUTER_API_KEY to server/.env">
            Mock AI
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {canUse && dirty && (
          <>
            <button onClick={onDiscard} className={outlineBtn} title="Discard changes">
              <Undo2 className="size-3.5" />
            </button>
            <button
              onClick={onSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
              title="Save (Ctrl/Cmd+S)"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save
            </button>
          </>
        )}
        {canUse && !showCode && <DeviceToggle device={device} setDevice={setDevice} />}
        <button onClick={onToggleCode} disabled={!canUse} className={cn(outlineBtn, showCode && 'bg-zinc-100 text-zinc-900')}>
          {showCode ? <Eye className="size-3.5" /> : <Code2 className="size-3.5" />}
          <span className="hidden sm:inline">{showCode ? 'Preview' : 'Code'}</span>
          {dirty && <span className="size-1.5 rounded-full bg-amber-500" title="Unsaved changes" />}
        </button>
        <a
          href={`/preview/${project._id}`}
          target="_blank"
          rel="noreferrer"
          className={cn(outlineBtn, 'hidden md:inline-flex', !canUse && 'pointer-events-none opacity-40')}
        >
          <ExternalLink className="size-3.5" /> Open Preview
        </a>
        <VersionsMenu projectId={project._id} disabled={!canUse} refreshKey={versionsKey} onRestored={onRestored} />
        {canUse && <SecurityBadge security={project.security} disabled={!canUse} onFix={onSecurityFix} />}
        <PublishMenu project={project} disabled={!canUse} onChange={onPublishChange} onFix={onSecurityFix} />
        <button onClick={onExport} disabled={!canUse} className={outlineBtn} title="Download as a Vite project (.zip)">
          <Download className="size-3.5" /> <span className="hidden lg:inline">Export</span>
        </button>
        <button onClick={onLogout} className={cn(outlineBtn, 'hidden xl:inline-flex')}>
          Sign out
        </button>
      </div>
    </header>
  );
}
