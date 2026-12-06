// Helpers for the virtual file system of a generated project.
// A "file map" is a plain object: { '/App.js': 'code...', '/styles.css': '...' }.

// Only these kinds of paths are allowed: /App.js, /styles.css, /components/Hero.jsx ...
export const FILE_PATH_RE = /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|jsx|css)$/;
// Sandpack's React template already provides these, so the AI must not overwrite them.
export const RESERVED_PATHS = new Set(['/index.js', '/index.jsx', '/package.json', '/public/index.html']);
export const MAX_FILES = 40;
export const MAX_TOTAL_BYTES = 1_000_000;

export const filesToMap = (arr = []) => Object.fromEntries(arr.map((f) => [f.path, f.content]));

export const mapToFiles = (map = {}) =>
  Object.entries(map)
    .sort(([a], [b]) => (a === '/App.js' ? -1 : b === '/App.js' ? 1 : a.localeCompare(b)))
    .map(([path, content]) => ({ path, content }));

export function normalizePath(p) {
  let path = String(p || '').trim().replace(/\\/g, '/');
  if (path.startsWith('./')) path = path.slice(1);
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.startsWith('/src/')) path = path.slice(4); // models sometimes add a src/ prefix
  return path;
}

/** Returns an error message if the file map is unacceptable, else null. */
export function checkFileMap(map) {
  const paths = Object.keys(map);
  if (!paths.length) return 'The project has no files';
  if (paths.length > MAX_FILES) return `Too many files (max ${MAX_FILES})`;
  if (map['/App.js'] === undefined) return 'The project must contain /App.js';
  for (const path of paths) {
    if (!FILE_PATH_RE.test(path)) return `Invalid file path: ${path}`;
    if (RESERVED_PATHS.has(path)) return `${path} is provided automatically and can't be edited`;
    if (typeof map[path] !== 'string') return `File ${path} must be text`;
  }
  const total = paths.reduce((sum, p) => sum + map[p].length, 0);
  if (total > MAX_TOTAL_BYTES) return 'The project is too large';
  return null;
}

// --- Path resolution (shared by the validator, revision checks and the site builder) ---

export function dirname(p) {
  const parts = p.split('/');
  parts.pop();
  return parts.join('/') || '/';
}

export function joinPath(baseDir, relative) {
  const out = baseDir.split('/').filter(Boolean);
  for (const part of relative.split('/').filter(Boolean)) {
    if (part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `/${out.join('/')}`;
}

export const stripExt = (p) => p.replace(/\.(js|jsx|css|ts|tsx)$/, '');

/** Find which file an import like './components/Hero' points to, or null. */
export function resolveImport(map, fromPath, specifier) {
  const target = joinPath(dirname(fromPath), specifier);
  const candidates = [target, `${target}.js`, `${target}.jsx`, `${target}/index.js`, `${target}/index.jsx`];
  return candidates.find((c) => map[c] !== undefined) || null;
}

const IMPORT_RE = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+)['"]([^'"]+)['"]/g;

/** All import specifiers in a JS file. */
export function findImports(code) {
  const out = [];
  for (const m of code.matchAll(IMPORT_RE)) out.push(m[1]);
  return out;
}

/** Local imports (./ or ../) that don't resolve to a file in the project. */
export function findBrokenImports(map) {
  const broken = [];
  for (const [path, code] of Object.entries(map)) {
    if (path.endsWith('.css')) continue;
    for (const spec of findImports(code)) {
      if (!spec.startsWith('.')) continue;
      if (!resolveImport(map, path, spec)) broken.push({ from: path, specifier: spec });
    }
  }
  return broken;
}

/** npm packages imported by the project (react/react-dom excluded). */
export function detectDependencies(map) {
  const deps = {};
  for (const [path, code] of Object.entries(map)) {
    if (path.endsWith('.css')) continue;
    for (const spec of findImports(code)) {
      if (spec.startsWith('.') || spec.startsWith('/') || /^https?:/.test(spec)) continue;
      const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
      if (pkg !== 'react' && pkg !== 'react-dom') deps[pkg] = 'latest';
    }
  }
  return deps;
}
