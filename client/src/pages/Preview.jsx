// Full-screen preview of your own project, with export and publish shortcuts.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ArrowLeft, Download } from 'lucide-react';
import { SandpackPreview, SandpackProvider } from '@codesandbox/sandpack-react';
import { api } from '../api/client.js';
import { DeviceToggle, PublishMenu } from '../components/builder/Menus.jsx';
import { DEVICES } from '../components/builder/devices.js';
import { FullPageSpinner, LogoMark } from '../components/ui.jsx';
import { outlineBtn } from '../components/builder/BuilderHeader.jsx';
import { exportProjectZip, hasFiles, sandpackSetup } from '../lib/project.js';
import { cn } from '../lib/utils.js';

export default function Preview() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [device, setDevice] = useState('desktop');

  useEffect(() => {
    api(`/projects/${id}`)
      .then((d) => {
        if (!hasFiles(d.project)) {
          toast.error('This project has no website yet');
          return navigate(`/projects/${id}`, { replace: true });
        }
        setProject(d.project);
      })
      .catch((err) => {
        toast.error(err.message);
        navigate('/', { replace: true });
      });
  }, [id, navigate]);

  if (!project) return <FullPageSpinner />;

  return (
    <div className="flex h-screen flex-col bg-white text-zinc-900">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200 px-3">
        <Link to={`/projects/${id}`} className={outlineBtn}>
          <ArrowLeft className="size-3.5" /> Back to editor
        </Link>
        <LogoMark className="ml-1 size-5 text-zinc-900" />
        <span className="hidden truncate text-sm font-semibold sm:block">{project.name}</span>
        <div className="ml-auto flex items-center gap-1.5">
          <DeviceToggle device={device} setDevice={setDevice} />
          <button onClick={() => exportProjectZip(project)} className={outlineBtn}>
            <Download className="size-3.5" /> <span className="hidden sm:inline">Export</span>
          </button>
          <PublishMenu project={project} onChange={(p) => setProject((old) => ({ ...old, ...p }))} />
        </div>
      </header>
      <div className={cn('flex min-h-0 flex-1 justify-center', device !== 'desktop' && 'bg-zinc-100')}>
        <div className={cn('h-full', device !== 'desktop' && 'py-4')} style={{ width: DEVICES[device].width, maxWidth: '100%' }}>
          <SandpackProvider {...sandpackSetup(project.files)} className="!h-full">
            <SandpackPreview
              className={cn('!h-full', device !== 'desktop' && 'overflow-hidden rounded-xl shadow-lg ring-1 ring-zinc-200')}
              showNavigator={false}
              showOpenInCodeSandbox={false}
              showRefreshButton
            />
          </SandpackProvider>
        </div>
      </div>
    </div>
  );
}
