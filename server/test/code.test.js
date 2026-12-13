// Unit tests for the helpers that clean up and apply model output. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSyntax, extractCode, extractJson, normalizeContent, selfCloseVoidTags, validateAndFixCode } from '../src/ai/codeValidator.js';
import { applyOperations, parseRevision, searchReplace } from '../src/ai/revisions.js';
import { selectRelevantFiles, tidyPlan } from '../src/ai/index.js';
import { checkFileMap, detectDependencies, findBrokenImports, resolveImport } from '../src/lib/files.js';
import { buildSiteHtml } from '../src/services/siteBuilder.js';
import { pMap } from '../src/lib/pmap.js';
import { nameFromPrompt } from '../src/lib/text.js';

test('extractCode takes the first fenced block, or handles a missing closing fence', () => {
  assert.equal(extractCode('Here you go:\n```jsx\nconst a = 1;\n```\nDone'), 'const a = 1;');
  assert.equal(extractCode('```css\nbody{}\n'), 'body{}');
  assert.equal(extractCode('plain code'), 'plain code');
});

test('extractJson survives fences, chatter and trailing commas', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a": [1, 2,],}\n```'), { a: [1, 2] });
  assert.throws(() => extractJson('no json'), /no JSON/);
});

test('normalizeContent undoes double escaping', () => {
  assert.equal(normalizeContent('a\\nb\\nc'), 'a\nb\nc');
  assert.equal(normalizeContent('<div className=\\"x\\">'), '<div className="x">');
});

test('selfCloseVoidTags handles arrow functions and leaves components alone', () => {
  const code = `<input onChange={(e) => setV(e.target.value)} className='x'>
<img src='a.png' alt="it's">
<br/>
<Input>child</Input>`;
  const out = selfCloseVoidTags(code);
  assert.match(out, /<input onChange=\{\(e\) => setV\(e\.target\.value\)\} className='x' \/>/);
  assert.match(out, /<img src='a\.png' alt="it's" \/>/);
  assert.match(out, /<br\/>/);
  assert.match(out, /<Input>child<\/Input>/, 'capitalised components are not void elements');
});

test('validateAndFixCode fixes common AI mistakes', () => {
  const raw = '```jsx\nfunction Hero() {\n  return <label for="n" class="a"><img src="x"></label>;\n}\n```';
  const { code, warnings } = validateAndFixCode(raw, '/components/Hero.js');
  assert.match(code, /^import React from 'react';/);
  assert.match(code, /htmlFor="n"/);
  assert.match(code, /className="a"/);
  assert.match(code, /<img src="x" \/>/);
  assert.match(code, /export default Hero;/);
  assert.ok(warnings.length >= 4);
});

test('validateAndFixCode corrects wrong import folders using the plan', () => {
  const code = "import React from 'react';\nimport Header from './Header';\nimport './styles.css';\nexport default function App() { return <Header />; }";
  const { code: fixed } = validateAndFixCode(code, '/App.js', { plannedPaths: ['/App.js', '/styles.css', '/components/Header.js'] });
  assert.match(fixed, /from '\.\/components\/Header'/);
  const nested = validateAndFixCode("import React from 'react';\nimport Card from './Card';\nexport default function A() { return <Card />; }", '/components/Grid.js', {
    plannedPaths: ['/components/ui/Card.js', '/components/Grid.js'],
  });
  assert.match(nested.code, /from '\.\/ui\/Card'/);
});

test('tidyPlan drops bad paths and always includes App.js + styles.css', () => {
  const plan = tidyPlan({ projectName: 'x', projectDescription: '', files: [
    { path: 'components/Hero.js', description: 'hero' },
    { path: '/index.js', description: 'entry' },
    { path: '/components/Hero.js', description: 'dupe' },
    { path: '/evil/../x.sh', description: 'nope' },
  ] });
  assert.deepEqual(plan.files.map((f) => f.path), ['/App.js', '/components/Hero.js', '/styles.css']);
});

test('parseRevision reads edits, new files and deletes in order', () => {
  const text = `<summary>Made it blue.</summary>
<edit path="/styles.css">
<search>
--accent: red;
</search>
<replace>
--accent: blue;
</replace>
</edit>
<file path="components/New.js">
\`\`\`jsx
export default function New() { return <p>Hi</p>; }
\`\`\`
</file>
<delete path="/components/Old.js" />`;
  const { summary, ops } = parseRevision(text);
  assert.equal(summary, 'Made it blue.');
  assert.deepEqual(ops.map((o) => [o.op, o.path]), [['update', '/styles.css'], ['write', '/components/New.js'], ['delete', '/components/Old.js']]);
  assert.equal(ops[0].search, '--accent: red;');
  assert.equal(ops[1].content, 'export default function New() { return <p>Hi</p>; }');
});

test('searchReplace: exact, whitespace-tolerant, and refuses ambiguous matches', () => {
  assert.equal(searchReplace('a\nb\nc', 'b', 'B'), 'a\nB\nc');
  assert.equal(searchReplace('  <h1>Hi</h1>\n  <p>x</p>', '<h1>Hi</h1>\n<p>x</p>', '<h1>Yo</h1>'), '<h1>Yo</h1>');
  assert.equal(searchReplace('x x', 'x', 'y'), null);
  assert.equal(searchReplace('abc', 'zzz', 'y'), null);
});

test('applyOperations is all-or-nothing', () => {
  const files = { '/App.js': 'A', '/styles.css': 'body{}' };
  const ok = applyOperations(files, [{ op: 'update', path: '/styles.css', search: 'body{}', replace: 'body{color:red}' }]);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.files['/styles.css'], 'body{color:red}');
  assert.equal(files['/styles.css'], 'body{}', 'input is not mutated');
  const bad = applyOperations(files, [{ op: 'delete', path: '/App.js' }, { op: 'update', path: '/nope.js', search: 'a', replace: 'b' }]);
  assert.equal(bad.errors.length, 2);
});

test('file map helpers', () => {
  const map = {
    '/App.js': "import H from './components/Header';\nimport './styles.css';\nimport { motion } from 'framer-motion';\nimport Missing from './components/Missing';",
    '/styles.css': '',
    '/components/Header.js': "import x from '../App';",
  };
  assert.equal(resolveImport(map, '/App.js', './components/Header'), '/components/Header.js');
  assert.deepEqual(findBrokenImports(map), [{ from: '/App.js', specifier: './components/Missing' }]);
  assert.deepEqual(detectDependencies(map), { 'framer-motion': 'latest' });
  assert.equal(checkFileMap({ '/styles.css': '' }), 'The project must contain /App.js');
  assert.match(checkFileMap({ '/App.js': '', '/../etc/passwd.js': '' }), /Invalid file path/);
  assert.equal(checkFileMap({ '/App.js': 'x', '/components/A.jsx': 'y' }), null);
});

test('buildSiteHtml bundles files and maps npm packages to esm.sh', async () => {
  const { html, csp } = await buildSiteHtml({
    title: 'Test <Site>',
    files: {
      '/App.js': "import React from 'react';\nimport './styles.css';\nimport Hero from './components/Hero';\nimport { motion } from 'framer-motion';\nexport default function App() { return <motion.div><Hero /></motion.div>; }",
      '/components/Hero.js': "export default function Hero() { return <h1>{'Hello </script> world'}</h1>; }",
      '/styles.css': 'body { color: red; }',
    },
  });
  assert.match(html, /<title>Test &lt;Site&gt;<\/title>/);
  assert.match(html, /"framer-motion":"https:\/\/esm\.sh\/\*framer-motion"/);
  assert.match(html, /color:red|color: red/);
  assert.ok(!/Hello <\/script>/.test(html), '</script> inside code is escaped');
  // Strict CSP: our two inline scripts by hash, no network access, sandboxed.
  assert.equal((csp.match(/'sha256-[A-Za-z0-9+/=]+'/g) || []).length, 2);
  assert.match(csp, /^sandbox allow-scripts/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /form-action 'none'/);
  await assert.rejects(buildSiteHtml({ title: 'x', files: { '/App.js': "import X from './Nope';" } }), /Cannot find '\.\/Nope'/);
  // Images only from the hosts the AI uses, so a page can't leak typed data through an image URL.
  assert.match(csp, /img-src data: blob: https:\/\/images\.unsplash\.com/);
  assert.ok(!/img-src[^;]*https:(?:\s|;|$)/.test(csp), 'no blanket https: image source');
});

test('buildSiteHtml refuses code from URLs and odd package names', async () => {
  const build = (code) => buildSiteHtml({ title: 'x', files: { '/App.js': `${code}\nexport default function App() { return null; }` } });
  await assert.rejects(build("import x from '//esm.sh/gh/someone/repo/x.js';"), /Importing code from a URL is not allowed/);
  await assert.rejects(build("import x from 'https://esm.sh/some-package';"), /Importing code from a URL is not allowed/);
  await assert.rejects(build("const m = () => import('https://evil.example/x.js');"), /Importing code from a URL is not allowed/);
  await assert.rejects(build("import x from 'gh/someone/repo';"), /is not an npm package/);
  // A specifier that would close the import map's <script> tag is refused.
  await assert.rejects(build("import x from '</script><meta http-equiv=refresh content=0>';"), /not a valid npm package name/);
  // Normal packages, subpaths and scoped packages still build.
  const { html } = await build("import { FaBolt } from 'react-icons/fa';\nimport { BoltIcon } from '@heroicons/react/24/solid';\nconsole.log(FaBolt, BoltIcon);");
  assert.match(html, /"react-icons\/fa":"https:\/\/esm\.sh\/\*react-icons\/fa"/);
  assert.match(html, /"@heroicons\/react\/24\/solid"/);
});

test('pMap respects concurrency and keeps order', async () => {
  let running = 0;
  let peak = 0;
  const out = await pMap([30, 10, 20, 5], async (ms, i) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, ms));
    running--;
    return i;
  }, { concurrency: 2 });
  assert.deepEqual(out, [0, 1, 2, 3]);
  assert.equal(peak, 2);
});

test('nameFromPrompt makes a short title', () => {
  assert.equal(nameFromPrompt('Build a landing page for a coffee shop in Goa'), 'Coffee Shop In Goa');
  assert.equal(nameFromPrompt('portfolio website for a photographer'), 'Photographer');
  assert.equal(nameFromPrompt('A landing page for a specialty coffee roastery in Bengaluru'), 'Specialty Coffee Roastery');
  assert.equal(nameFromPrompt('!!!'), 'Untitled Website');
});

test('checkSyntax catches broken files (like the stray "·" a real free model wrote)', async () => {
  assert.equal(await checkSyntax("export default function A() { return <p>{a ?? ''}</p>; }", '/A.js'), null);
  const err = await checkSyntax("export default function A() { return <p>{a · ''}</p>; }", '/A.js');
  assert.match(err, /line 1/);
  assert.equal(await checkSyntax('body { color: red; }', '/styles.css'), null);
});

test('selectRelevantFiles sends only the files a request is about', () => {
  const files = { '/App.js': 'a', '/styles.css': 'b', '/components/Testimonials.js': 'c', '/components/Menu.js': 'd', '/components/Footer.js': 'e' };
  const one = selectRelevantFiles(files, 'Recreate the testimonials section with 3 reviews');
  assert.deepEqual(Object.keys(one.relevant).sort(), ['/App.js', '/components/Testimonials.js', '/styles.css']);
  assert.deepEqual(one.otherPaths, ['/components/Menu.js', '/components/Footer.js']);
  assert.equal(Object.keys(selectRelevantFiles(files, 'Switch to a dark theme').relevant).length, 5, 'site-wide -> everything');
  assert.equal(Object.keys(selectRelevantFiles(files, 'Make it pop').relevant).length, 5, 'no match -> everything');
  assert.ok(selectRelevantFiles(files, 'Fix the error in /components/Menu.js').relevant['/components/Menu.js']);
});
