// The builder layout:
// light header on top; a 320px sidebar with Chat / Files tabs; and on the right
// either the build progress dashboard or the Sandpack preview (+ code when toggled).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Eye, FolderTree, MessageSquare } from 'lucide-react';
import { api, streamApi } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import BuilderHeader from '../components/builder/BuilderHeader.jsx';
import ChatPanel from '../components/builder/ChatPanel.jsx';
import FileTree from '../components/builder/FileTree.jsx';
import Workspace from '../components/builder/Workspace.jsx';
import ProgressDashboard from '../components/builder/ProgressDashboard.jsx';
import { FullPageSpinner } from '../components/ui.jsx';
import { cn } from '../lib/utils.js';
import { exportProjectZip, hasFiles } from '../lib/project.js';

/** Build the file checklist state from a polled project (e.g. after a page refresh). */
const statusFromProject = (p) => Object.fromEntries((p.generatedPaths || []).map((path) => [path, { status: 'done' }]));

function SidebarTab({ active, onClick, icon: Icon, children }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-medium',
        active ? 'border-b-2 border-zinc-900 text-zinc-900' : 'text-zinc-400 hover:text-zinc-700',
      )}
    >
      <Icon className="size-3.5" /> {children}
    </button>
  );
}

export default function Builder() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { logout } = useAuth();

  const [project, setProject] = useState(null);
  const [aiMode, setAiMode] = useState(null);
  const [leftTab, setLeftTab] = useState('chat'); // chat | files
  const [showCode, setShowCode] = useState(false);
  const [activeFile, setActiveFile] = useState('/App.js');
  const [device, setDevice] = useState('desktop');
  const [mobileView, setMobileView] = useState('chat'); // small screens show one panel at a time
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [workspaceKey, setWorkspaceKey] = useState(0); // bump to reload Sandpack with saved files
  const [versionsKey, setVersionsKey] = useState(0);
  const editorFiles = useRef({}); // live contents of the code editor

  // Live AI job state
  const [job, setJob] = useState(null); // null | 'generate' | 'chat'
  const [steps, setSteps] = useState([]);
  const [plan, setPlan] = useState([]);
  const [fileStatus, setFileStatus] = useState({});
  const [editChars, setEditChars] = useState(0);
  const [thinking, setThinking] = useState(false);
  const startedRef = useRef(false); // never start generation twice for the same page visit

  const busy = job !== null;

  /** Replace the project with a saved version from the server and reload the editor. */
  const showSaved = useCallback((p) => {
    setProject(p);
    setDirty(false);
    setWorkspaceKey((k) => k + 1);
    setVersionsKey((k) => k + 1);
  }, []);

  useEffect(() => {
    api(`/projects/${id}`)
      .then((d) => {
        setProject(d.project);
        setAiMode(d.aiMode);
        setPlan(d.project.plan || []);
        setFileStatus(statusFromProject(d.project));
      })
      .catch((err) => {
        toast.error(err.message);
        navigate('/', { replace: true });
      });
  }, [id, navigate]);

  /** Runs an AI endpoint and turns its stream of events into UI updates. */
  const runJob = useCallback(
    async (kind, path, body) => {
      setJob(kind);
      setSteps([]);
      setEditChars(0);
      setThinking(false);
      if (kind === 'generate') {
        setPlan([]);
        setFileStatus({});
      }
      setMobileView(kind === 'generate' ? 'site' : 'chat');
      try {
        await streamApi(path, {
          body,
          onEvent(event, data) {
            if (event === 'steps') setSteps(data);
            else if (event === 'step') setSteps((s) => s.map((x) => (x.id === data.id ? { ...x, status: data.status } : x)));
            else if (event === 'plan') setPlan(data.files);
            else if (event === 'file') setFileStatus((s) => ({ ...s, [data.path]: { status: data.status, chars: data.chars } }));
            else if (event === 'message') setProject((p) => ({ ...p, messages: [...p.messages, data] }));
            else if (event === 'token') setEditChars((n) => n + data.text.length);
            else if (event === 'thinking') setThinking(true);
            else if (event === 'done') {
              showSaved(data.project);
              setMobileView('site');
              toast.success(kind === 'generate' ? 'Your website is ready' : 'Website updated');
            } else if (event === 'error') {
              setProject((p) => ({ ...p, status: hasFiles(p) ? 'ready' : 'error' }));
              toast.error(data.message);
            }
          },
        });
      } catch (err) {
        toast.error(err.message);
      } finally {
        setJob(null);
      }
    },
    [showSaved],
  );

  const generate = useCallback(() => runJob('generate', `/projects/${id}/generate`), [id, runJob]);

  // A brand-new project starts building as soon as the page opens.
  useEffect(() => {
    if (project?.status === 'pending' && !startedRef.current) {
      startedRef.current = true;
      generate();
    }
  }, [project?.status, generate]);

  // If a job is running from an earlier visit (e.g. page refresh), poll until it finishes.
  useEffect(() => {
    if (busy || project?.status !== 'generating') return;
    const t = setInterval(async () => {
      try {
        const d = await api(`/projects/${id}`);
        setPlan(d.project.plan || []);
        setFileStatus(statusFromProject(d.project));
        if (d.project.status !== 'generating') showSaved(d.project);
      } catch {
        /* try again next tick */
      }
    }, 2500);
    return () => clearInterval(t);
  }, [busy, project?.status, id, showSaved]);

  const sendChat = useCallback(
    (message) => {
      if (dirty && !confirm('You have unsaved code edits. The AI works from the last saved version, so they will be lost. Continue?')) return;
      setLeftTab('chat');
      runJob('chat', `/projects/${id}/chat`, { message });
    },
    [dirty, id, runJob],
  );

  async function saveCode() {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const { project: p, warnings } = await api(`/projects/${id}/files`, { method: 'PUT', body: { files: editorFiles.current } });
      setProject((old) => ({ ...old, ...p }));
      setDirty(false);
      setVersionsKey((k) => k + 1);
      if (warnings?.length) toast.warning(`Saved, but check this: ${warnings.join(', ')}`);
      else toast.success('Code saved');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Cmd/Ctrl+S saves.
  const saveRef = useRef(saveCode);
  saveRef.current = saveCode;
  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Warn before closing the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e) => e.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const onFixError = useCallback((msg) => sendChat(`The preview shows this error: "${msg}". Please fix it.`), [sendChat]);

  const filePaths = useMemo(() => {
    if (hasFiles(project)) return Object.keys(project.files);
    return plan.map((f) => f.path);
  }, [project, plan]);

  if (!project) return <FullPageSpinner />;

  const serverBusy = project.status === 'generating' && !busy;
  const built = hasFiles(project);
  const canUse = built && !busy && !serverBusy;
  const building = job === 'generate' || (serverBusy && !built);
  const doneCount = plan.filter((f) => fileStatus[f.path]?.status === 'done').length;
  const stepDetail = {
    files: plan.length ? `${doneCount}/${plan.length} files` : undefined,
    code: editChars ? `${editChars.toLocaleString()} chars` : undefined,
  };

  let rightPanel;
  if (building) {
    rightPanel = <ProgressDashboard plan={plan} fileStatus={fileStatus} thinking={thinking} />;
  } else if (!built) {
    rightPanel = (
      <div className="grid h-full place-items-center bg-zinc-50 p-6 text-center text-sm text-zinc-400">
        <p>No website yet. {project.status === 'error' && 'Use "Try generating again" in the chat.'}</p>
      </div>
    );
  } else {
    rightPanel = (
      <div className="relative h-full">
        <Workspace
          key={workspaceKey}
          files={project.files}
          showCode={showCode}
          device={device}
          activeFile={activeFile}
          onActiveFileChange={setActiveFile}
          onDirtyChange={setDirty}
          filesRef={editorFiles}
          onFixError={onFixError}
          busy={busy || serverBusy}
        />
        {job === 'chat' && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-zinc-100">
            <div className="h-full w-1/3 animate-[progress_1.2s_ease-in-out_infinite] bg-zinc-900" />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white text-zinc-900">
      <BuilderHeader
        project={project}
        aiMode={aiMode}
        canUse={canUse}
        showCode={showCode}
        onToggleCode={() => {
          setShowCode((s) => !s);
          setMobileView('site');
        }}
        device={device}
        setDevice={setDevice}
        dirty={dirty}
        saving={saving}
        onSave={saveCode}
        onDiscard={() => showSaved(project)}
        versionsKey={versionsKey}
        onRestored={showSaved}
        onRename={(name) => setProject((p) => ({ ...p, name }))}
        onPublishChange={(p) => setProject((old) => ({ ...old, ...p }))}
        onSecurityFix={sendChat}
        onExport={() => exportProjectZip(project).catch((err) => toast.error(`Export failed: ${err.message}`))}
        onBack={() => navigate('/')}
        onLogout={async () => {
          await logout();
          navigate('/login');
        }}
      />

      {/* Small screens: switch between the sidebar and the site */}
      <div className="flex border-b border-zinc-200 md:hidden">
        <SidebarTab active={mobileView === 'chat'} onClick={() => setMobileView('chat')} icon={MessageSquare}>
          Chat
        </SidebarTab>
        <SidebarTab active={mobileView === 'site'} onClick={() => setMobileView('site')} icon={Eye}>
          Website
        </SidebarTab>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            'w-full shrink-0 flex-col border-zinc-200 bg-white md:flex md:w-[320px] md:border-r',
            mobileView === 'chat' ? 'flex' : 'hidden',
          )}
        >
          <div className="flex border-b border-zinc-100">
            <SidebarTab active={leftTab === 'chat'} onClick={() => setLeftTab('chat')} icon={MessageSquare}>
              Chat
            </SidebarTab>
            <SidebarTab active={leftTab === 'files'} onClick={() => setLeftTab('files')} icon={FolderTree}>
              Files
            </SidebarTab>
          </div>
          <div className="min-h-0 flex-1">
            {leftTab === 'chat' ? (
              <ChatPanel
                project={project}
                busy={busy || serverBusy}
                steps={steps}
                stepDetail={stepDetail}
                thinking={thinking}
                onSend={sendChat}
                onRetry={generate}
              />
            ) : (
              <FileTree
                paths={filePaths}
                activeFile={built ? activeFile : null}
                statusOf={building ? (p) => fileStatus[p]?.status || 'pending' : undefined}
                onSelect={
                  canUse
                    ? (path) => {
                        setActiveFile(path);
                        setShowCode(true);
                        setMobileView('site');
                      }
                    : undefined
                }
                emptyText="Files appear here once the AI has planned your site."
              />
            )}
          </div>
        </aside>
        <section className={cn('min-w-0 flex-1 md:block', mobileView === 'site' ? 'block' : 'hidden')}>{rightPanel}</section>
      </div>
    </div>
  );
}
