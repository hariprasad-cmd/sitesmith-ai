// The right side of the builder once a project has files: Sandpack's live
// preview, plus the code editor side by side when "Code" is on. Editor and
// preview share one in-browser bundler,
// so typing shows up in the preview straight away.
import { useEffect, useMemo, useRef, useState } from 'react';
import { SandpackCodeEditor, SandpackPreview, SandpackProvider, useSandpack } from '@codesandbox/sandpack-react';
import { TriangleAlert, X } from 'lucide-react';
import { DEVICES } from './devices.js';
import { isProjectFile, sandpackSetup } from '../../lib/project.js';
import { cn } from '../../lib/utils.js';

/** Collect the project's own files from Sandpack's state ({ path: code }). */
function currentFiles(sandpackFiles) {
  return Object.fromEntries(
    Object.entries(sandpackFiles)
      .filter(([path]) => isProjectFile(path))
      .map(([path, file]) => [path, file.code]),
  );
}

/** Tells the parent whether the editor has unsaved changes, and how to read them. */
function DirtyWatcher({ savedFiles, onDirtyChange, filesRef }) {
  const { sandpack } = useSandpack();
  const files = currentFiles(sandpack.files);
  filesRef.current = files;
  const dirty =
    Object.keys(files).length !== Object.keys(savedFiles).length ||
    Object.entries(files).some(([path, code]) => savedFiles[path] !== code);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  return null;
}

/** Keeps the Files tab and Sandpack's open file in sync, both ways. */
function ActiveFileSync({ activeFile, onActiveFileChange }) {
  const { sandpack } = useSandpack();
  // Remember the last file we know Sandpack has open, so neither side echoes
  // the other's change back (which would bounce between two files).
  const lastSeen = useRef(sandpack.activeFile);

  useEffect(() => {
    if (activeFile && activeFile !== sandpack.activeFile && sandpack.files[activeFile]) {
      lastSeen.current = activeFile;
      sandpack.openFile(activeFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFile]);

  useEffect(() => {
    if (sandpack.activeFile === lastSeen.current) return;
    lastSeen.current = sandpack.activeFile;
    if (isProjectFile(sandpack.activeFile)) onActiveFileChange(sandpack.activeFile); // user clicked an editor tab
  }, [sandpack.activeFile, onActiveFileChange]);
  return null;
}

/**
 * Shows Sandpack's compile/runtime error with a "Fix with AI" button.
 * Network hiccups from the CDN are ignored (they aren't problems in the user's code).
 */
function ErrorBanner({ onFix, disabled }) {
  const { sandpack } = useSandpack();
  const [dismissed, setDismissed] = useState(null);
  const message = sandpack.error?.message;
  if (!message || dismissed === message || /Failed to fetch|net::ERR|csbops/i.test(message)) return null;
  const short = message.split('\n').slice(0, 3).join(' ').slice(0, 300);
  return (
    <div className="absolute inset-x-3 top-3 z-10 flex items-start gap-2 rounded-lg border border-red-200 bg-white p-3 text-sm shadow-lg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-500" />
      <p className="flex-1 text-red-700">
        The page hit an error: <code className="text-xs">{short}</code>
      </p>
      <button
        disabled={disabled}
        onClick={() => onFix(short)}
        className="rounded-lg bg-zinc-950 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
      >
        Fix with AI
      </button>
      <button onClick={() => setDismissed(message)} aria-label="Dismiss" className="text-zinc-400 hover:text-zinc-900">
        <X className="size-4" />
      </button>
    </div>
  );
}

export default function Workspace({
  files,
  showCode,
  device,
  activeFile,
  onActiveFileChange,
  onDirtyChange,
  filesRef,
  onFixError,
  busy,
}) {
  // Memoised: a new options object on every render makes Sandpack reset the
  // open file back to /App.js, so only rebuild it when the saved files change.
  const setup = useMemo(() => sandpackSetup(files), [files]);
  return (
    <SandpackProvider {...setup} className="!h-full">
      <DirtyWatcher savedFiles={files} onDirtyChange={onDirtyChange} filesRef={filesRef} />
      <ActiveFileSync activeFile={activeFile} onActiveFileChange={onActiveFileChange} />
      <div className="flex h-full">
        {showCode && (
          <div className="h-full min-w-0 flex-1 border-r border-zinc-200">
            <SandpackCodeEditor className="!h-full" showTabs showLineNumbers showInlineErrors closableTabs wrapContent readOnly={busy} />
          </div>
        )}
        <div className={cn('relative h-full min-w-0', showCode ? 'flex-1' : 'flex-[2]')}>
          <ErrorBanner onFix={onFixError} disabled={busy} />
          <div className={cn('flex h-full justify-center overflow-auto', device !== 'desktop' && !showCode && 'bg-zinc-100')}>
            <div
              className={cn('h-full transition-[width] duration-300', device !== 'desktop' && !showCode && 'py-4')}
              style={{ width: showCode ? '100%' : DEVICES[device].width, maxWidth: '100%' }}
            >
              <SandpackPreview
                className={cn('!h-full', device !== 'desktop' && !showCode && 'overflow-hidden rounded-xl shadow-lg ring-1 ring-zinc-200')}
                showNavigator={false}
                showOpenInCodeSandbox={false}
                showRefreshButton
              />
            </div>
          </div>
        </div>
      </div>
    </SandpackProvider>
  );
}
