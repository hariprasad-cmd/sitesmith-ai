// Helpers for generated React projects on the client: Sandpack setup and zip export.

// Same list the server uses (server/src/ai/prompts.js): Tailwind + Font Awesome.
export const EXTERNAL_RESOURCES = [
  'https://cdn.tailwindcss.com',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css',
];

const FILE_PATH_RE = /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|jsx|css)$/;
const RESERVED = new Set(['/index.js', '/index.jsx', '/package.json', '/public/index.html']);

/** Is this one of the project's own files (not a Sandpack template file)? */
export const isProjectFile = (path) => FILE_PATH_RE.test(path) && !RESERVED.has(path);

export const hasFiles = (project) => Boolean(project?.files && project.files['/App.js'] !== undefined);

/** npm packages imported by the files, so Sandpack can install them. */
export function detectDependencies(files) {
  const deps = {};
  const re = /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/g;
  for (const [path, code] of Object.entries(files || {})) {
    if (path.endsWith('.css')) continue;
    for (const m of code.matchAll(re)) {
      const spec = m[1];
      if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('http')) continue;
      const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
      if (pkg !== 'react' && pkg !== 'react-dom') deps[pkg] = 'latest';
    }
  }
  return deps;
}

// Light Sandpack theme matching the builder UI.
export const SANDPACK_THEME = {
  colors: {
    surface1: '#ffffff',
    surface2: '#f4f4f5',
    surface3: '#e4e4e7',
    clickable: '#71717a',
    base: '#09090b',
    disabled: '#a1a1aa',
    hover: '#18181b',
    accent: '#18181b',
    error: '#ef4444',
    errorSurface: '#fef2f2',
  },
  font: {
    body: "'Urbanist', system-ui, -apple-system, sans-serif",
    mono: "'Geist Mono', ui-monospace, monospace",
    size: '13px',
    lineHeight: '1.6',
  },
};

/** Props for <SandpackProvider> from a project's files. */
export function sandpackSetup(files) {
  return {
    template: 'react',
    theme: SANDPACK_THEME,
    files,
    customSetup: { dependencies: detectDependencies(files) },
    options: {
      externalResources: EXTERNAL_RESOURCES,
      activeFile: '/App.js',
      // The project's own files show in the file explorer; Sandpack's template files stay hidden.
      visibleFiles: Object.keys(files).filter(isProjectFile),
      recompileMode: 'delayed',
      recompileDelay: 600,
    },
  };
}

const slug = (name) => (name || 'website').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'website';

/**
 * Download the project as a ready-to-run Vite app (.zip).
 */
export async function exportProjectZip(project) {
  // JSZip is only needed when someone exports, so load it on demand.
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const files = project.files;
  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: slug(project.name),
        private: true,
        version: '0.1.0',
        type: 'module',
        scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
        dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1', ...detectDependencies(files) },
        devDependencies: { '@vitejs/plugin-react': '^4.3.4', vite: '^6.0.0' },
      },
      null,
      2,
    ),
  );
  // Generated components use the .js extension with JSX inside, so tell Vite to parse .js as JSX.
  zip.file(
    'vite.config.js',
    `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react({ include: /\\.(js|jsx)$/ })],
  esbuild: { loader: 'jsx', include: /src\\/.*\\.jsx?$/, exclude: [] },
  optimizeDeps: { esbuildOptions: { loader: { '.js': 'jsx' } } },
});
`,
  );
  zip.file(
    'index.html',
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${(project.name || 'My Website').replace(/</g, '&lt;')}</title>
${EXTERNAL_RESOURCES.map((u) => (u.endsWith('.css') ? `  <link rel="stylesheet" href="${u}" />` : `  <script src="${u}"></script>`)).join('\n')}
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/src/index.jsx"></script>
</body>
</html>
`,
  );
  zip.file(
    'src/index.jsx',
    `import React from 'react';
import { createRoot } from 'react-dom/client';
${files['/styles.css'] !== undefined ? "import './styles.css';\n" : ''}import App from './App';

createRoot(document.getElementById('root')).render(<App />);
`,
  );
  zip.file('README.md', `# ${project.name}\n\nGenerated with SiteSmith AI.\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n`);
  for (const [path, code] of Object.entries(files)) zip.file(`src${path}`, code);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug(project.name)}.zip`;
  a.click();
  URL.revokeObjectURL(url);
}
