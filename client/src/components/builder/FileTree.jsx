// The "Files" tab: the project's files as a folder tree.
// While the AI is still building, it shows the planned files with their status.
import { useMemo } from 'react';
import { CheckCircle2, Circle, FileCode, FileText, FolderOpen, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils.js';

function buildTree(paths) {
  const root = [];
  for (const filePath of [...paths].sort()) {
    const parts = filePath.split('/').filter(Boolean);
    let level = root;
    parts.forEach((name, i) => {
      const isLast = i === parts.length - 1;
      let node = level.find((n) => n.name === name);
      if (!node) {
        node = { name, path: `/${parts.slice(0, i + 1).join('/')}`, isDir: !isLast, children: [] };
        level.push(node);
      }
      level = node.children;
    });
  }
  // Folders first, then files.
  const sort = (nodes) => {
    nodes.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
    nodes.forEach((n) => sort(n.children));
    return nodes;
  };
  return sort(root);
}

function FileIcon({ name, status }) {
  if (status === 'done') return <CheckCircle2 className="size-3.5 text-emerald-500" />;
  if (status === 'active') return <Loader2 className="size-3.5 animate-spin text-zinc-900" />;
  if (status === 'pending') return <Circle className="size-3.5 text-zinc-300" />;
  if (name.endsWith('.css')) return <FileText className="size-3.5 text-sky-500" />;
  return <FileCode className="size-3.5 text-amber-500" />;
}

function TreeItem({ node, activeFile, onSelect, statusOf, depth = 0 }) {
  const pad = { paddingLeft: `${depth * 12 + 8}px` };
  if (node.isDir) {
    return (
      <div>
        <div className="flex select-none items-center gap-2 px-2 py-1 text-xs text-zinc-400" style={pad}>
          <FolderOpen className="size-3.5 text-zinc-800 opacity-60" />
          <span>{node.name}</span>
        </div>
        {node.children.map((child) => (
          <TreeItem key={child.path} node={child} activeFile={activeFile} onSelect={onSelect} statusOf={statusOf} depth={depth + 1} />
        ))}
      </div>
    );
  }
  return (
    <button
      onClick={() => onSelect?.(node.path)}
      disabled={!onSelect}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
        node.path === activeFile ? 'bg-zinc-100 font-medium text-zinc-950' : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900',
        !onSelect && 'cursor-default hover:bg-transparent',
      )}
      style={pad}
    >
      <FileIcon name={node.name} status={statusOf?.(node.path)} />
      <span className="truncate">{node.name}</span>
    </button>
  );
}

export default function FileTree({ paths, activeFile, onSelect, statusOf, emptyText = 'No files yet.' }) {
  const tree = useMemo(() => buildTree(paths), [paths]);
  return (
    <div className="h-full overflow-y-auto py-2">
      <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-400">Files</p>
      {tree.length ? (
        tree.map((node) => <TreeItem key={node.path} node={node} activeFile={activeFile} onSelect={onSelect} statusOf={statusOf} />)
      ) : (
        <p className="px-3 py-4 text-xs text-zinc-400">{emptyText}</p>
      )}
    </div>
  );
}
