// Automatic security scan for generated websites.
//
// Every site on this platform is AI-written code that nobody reviewed, and it
// gets published to the internet. Before that happens we look for patterns that
// would hurt visitors (code injection, data theft, phishing, leaked secrets,
// risky packages). It's a fast static scan (regular expressions over the
// source), so it runs on every save without slowing anything down.
//
// Severity:
//   high   -> publishing is blocked until fixed
//   medium -> warning shown to the user
//   low    -> informational

// Packages commonly used in small React sites. Anything else is "unverified".
export const KNOWN_PACKAGES = new Set([
  'react', 'react-dom', 'lucide-react', 'framer-motion', 'react-icons', 'clsx', 'classnames', 'date-fns',
  'dayjs', 'recharts', 'chart.js', 'react-chartjs-2', 'react-router-dom', '@heroicons/react', 'zustand',
  'three', '@react-three/fiber', '@react-three/drei', 'gsap', 'swiper', 'react-hot-toast', 'sonner', 'uuid',
  'lodash', 'react-intersection-observer', 'react-countup', 'react-type-animation', 'canvas-confetti',
  'embla-carousel-react', 'react-slick', 'react-player', 'marked', 'dompurify',
]);

// Hosts a published page is allowed to load scripts/styles/fonts from (mirrors the CSP in siteBuilder.js).
const TRUSTED_HOSTS = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com', 'esm.sh', 'fonts.googleapis.com', 'fonts.gstatic.com', 'images.unsplash.com', 'picsum.photos'];

const SECRET_PATTERNS = [
  { re: /sk-or-v1-[a-f0-9]{20,}/, what: 'OpenRouter API key' },
  { re: /sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/, what: 'OpenAI/Anthropic-style API key' },
  { re: /AKIA[0-9A-Z]{16}/, what: 'AWS access key' },
  { re: /AIza[0-9A-Za-z_-]{35}/, what: 'Google API key' },
  { re: /gh[pousr]_[A-Za-z0-9]{36,}/, what: 'GitHub token' },
  { re: /xox[baprs]-[A-Za-z0-9-]{10,}/, what: 'Slack token' },
  { re: /(?:sk|rk)_live_[A-Za-z0-9]{20,}/, what: 'Stripe secret key' },
  { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, what: 'private key' },
  { re: /mongodb(?:\+srv)?:\/\/[^\s'"`:]+:[^\s'"`@]+@/, what: 'database URL with a password' },
  { re: /\b(?:password|passwd|secret|api_?key|access_?token)\s*[:=]\s*['"`][^'"`\s]{8,}['"`]/i, what: 'hard-coded password or key' },
];

const BRANDS = /\b(paypal|bank|hdfc|icici|sbi|axis bank|kotak|paytm|phonepe|google pay|gpay|amazon|apple id|microsoft|outlook|office ?365|netflix|facebook|instagram|metamask|binance|coinbase|wallet seed|seed phrase)\b/i;

/** Line number (1-based) of a character index. */
const lineOf = (code, index) => code.slice(0, index).split('\n').length;

function* matches(code, re) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  for (const m of code.matchAll(g)) yield m;
}

/** Simple edit distance, used to spot look-alike package names (typosquatting). */
function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

const isTrustedUrl = (url) => {
  try {
    const host = new URL(url).hostname;
    return TRUSTED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
};

/** Each rule looks at one file and pushes findings. */
const RULES = [
  // --- Leaked secrets ---
  (code, add) => {
    for (const { re, what } of SECRET_PATTERNS) {
      for (const m of matches(code, re)) {
        add('high', 'secret', m.index, `Looks like a ${what} is written in the code. Anyone visiting the site could copy it.`, 'Remove it; static websites must never contain secret keys.');
      }
    }
  },
  // --- Running arbitrary code ---
  (code, add) => {
    for (const m of matches(code, /\beval\s*\(/)) add('high', 'eval', m.index, 'eval() runs any text as code, a classic way to inject malicious scripts.', 'Replace eval with normal code.');
    for (const m of matches(code, /\bnew\s+Function\s*\(/)) add('high', 'new-function', m.index, 'new Function() builds code from text, like eval().', 'Write the function normally.');
    for (const m of matches(code, /\bset(?:Timeout|Interval)\s*\(\s*['"`]/)) add('high', 'string-timer', m.index, 'setTimeout/setInterval with a string runs it as code.', 'Pass a function instead of a string.');
    for (const m of matches(code, /\bdocument\.write(?:ln)?\s*\(/)) add('high', 'document-write', m.index, 'document.write can inject unsafe HTML and breaks React apps.', 'Render with JSX instead.');
  },
  // --- Loading or running code from elsewhere ---
  (code, add) => {
    for (const m of matches(code, /createElement\s*\(\s*['"`]script['"`]\s*\)/)) add('high', 'script-injection', m.index, 'The code creates <script> tags at runtime, which can load code from anywhere.', 'Remove dynamic script loading.');
    for (const m of matches(code, /<script\b[^>]*\bsrc\s*=\s*\{?['"`]([^'"`]+)/i)) {
      if (!isTrustedUrl(m[1])) add('high', 'external-script', m.index, `Loads a script from an untrusted site (${m[1].slice(0, 60)}).`, 'Remove it or use an npm package instead.');
    }
    for (const m of matches(code, /(?:href|src|action)\s*=\s*\{?\s*['"`]\s*javascript:/i)) add('high', 'javascript-url', m.index, 'A javascript: link runs code when clicked, a common XSS trick.', 'Use an onClick handler instead.');
    // import x from '//host/x.js' and import('https://...') load code this scan never sees.
    for (const m of matches(code, /\b(?:from|import)\s*\(?\s*['"`]\s*(?:[a-z][a-z0-9+.-]*:|\/\/)([^'"`]*)/i)) {
      add('high', 'url-import', m.index, `Imports code straight from a URL (${m[0].slice(0, 60)}).`, 'Use a normal npm package name.');
    }
    for (const m of matches(code, /\bimport\s*\(\s*(?!['"`])/)) {
      add('high', 'dynamic-import', m.index, 'import() is called with a computed value, so it could load code from anywhere.', 'Import modules statically at the top of the file.');
    }
  },
  // --- Sending data away / phishing ---
  (code, add) => {
    for (const m of matches(code, /<form\b[^>]*\baction\s*=\s*\{?\s*['"`](https?:\/\/[^'"`]+)/i)) {
      add('high', 'external-form', m.index, `A form sends what visitors type to an outside site (${m[1].slice(0, 60)}).`, 'Handle the form in React (onSubmit) instead of posting it to another site.');
    }
    const hasPassword = /type\s*=\s*\{?\s*['"`]password['"`]/i.test(code);
    const hasCard = /(?:card[\s_-]?number|cvv|cvc|expiry|autoComplete\s*=\s*['"`]cc-)/i.test(code);
    if (hasPassword || hasCard) {
      const idx = code.search(hasPassword ? /type\s*=\s*\{?\s*['"`]password['"`]/i : /(?:card[\s_-]?number|cvv|cvc|expiry|autoComplete\s*=\s*['"`]cc-)/i);
      const brand = code.match(BRANDS);
      if (brand) {
        add('high', 'phishing', idx, `A ${hasPassword ? 'password' : 'payment card'} field on a page that mentions "${brand[0]}". This looks like a fake login or payment page.`, 'Remove credential and card fields; published sites cannot safely collect them.');
      } else {
        add('medium', 'sensitive-input', idx, `The site asks for a ${hasPassword ? 'password' : 'payment card'}, but a static site has no secure backend to handle it.`, 'Use a real auth or payment provider, or remove the field.');
      }
    }
    for (const m of matches(code, /\b(?:fetch|axios\.(?:get|post|put|delete)|navigator\.sendBeacon)\s*\(\s*['"`](https?:\/\/[^'"`]+)/)) {
      if (!isTrustedUrl(m[1])) add('medium', 'external-request', m.index, `Sends a request to an outside server (${m[1].slice(0, 60)}). Published sites block this.`, 'Remove it, or use local data.');
    }
    for (const m of matches(code, /new\s+(?:WebSocket|EventSource)\s*\(/)) add('medium', 'external-connection', m.index, 'Opens a live connection to a server. Published sites block this.', 'Remove it.');
    for (const m of matches(code, /<iframe\b[^>]*\bsrc\s*=\s*\{?['"`](https?:\/\/[^'"`]+)/i)) {
      if (!/youtube(?:-nocookie)?\.com\/embed|player\.vimeo\.com|google\.com\/maps\/embed/.test(m[1])) add('medium', 'external-iframe', m.index, `Embeds another website (${m[1].slice(0, 60)}).`, 'Only embed trusted services (YouTube, Vimeo, Google Maps).');
    }
    for (const m of matches(code, /localStorage\.setItem\s*\(\s*['"`][^'"`]*(?:token|password|secret|card)[^'"`]*['"`]/i)) add('medium', 'sensitive-storage', m.index, 'Stores a token, password or card detail in localStorage, where any script on the page can read it.', 'Do not store sensitive data in the browser.');
  },
  // --- XSS sinks ---
  (code, add) => {
    for (const m of matches(code, /dangerouslySetInnerHTML/)) add('medium', 'inner-html', m.index, 'dangerouslySetInnerHTML inserts raw HTML; if it ever contains user input, it enables XSS.', 'Render text with JSX instead.');
    for (const m of matches(code, /\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/)) add('medium', 'inner-html', m.index, 'Writes raw HTML into the page, which can enable XSS.', 'Use React state and JSX instead.');
  },
  // --- Abuse / obfuscation ---
  (code, add) => {
    for (const m of matches(code, /\b(?:coinhive|cryptonight|coin-?imp|webminer|crypto-?loot|minero)\b/i)) add('high', 'crypto-miner', m.index, 'Contains crypto-mining code that would use visitors\' devices.', 'Remove it.');
    for (const m of matches(code, /['"`][A-Za-z0-9+/=]{400,}['"`]/)) add('medium', 'obfuscated', m.index, 'Contains a very long encoded string; hidden code is a common malware trick.', 'Replace it with readable code or a normal image URL.');
    for (const m of matches(code, /\batob\s*\(/)) add('low', 'base64-decode', m.index, 'Decodes base64 at runtime (atob), sometimes used to hide code.', 'Make sure it only decodes harmless data.');
  },
  // --- Links / mixed content ---
  (code, add) => {
    for (const m of matches(code, /target\s*=\s*\{?\s*['"`]_blank['"`]/)) {
      const tag = code.slice(code.lastIndexOf('<', m.index), code.indexOf('>', m.index) + 1);
      if (!/noopener|noreferrer/.test(tag)) add('low', 'tabnabbing', m.index, 'A link opens a new tab without rel="noopener noreferrer", so the new page could take over this one.', 'Add rel="noopener noreferrer" (done automatically for AI-written code).');
    }
    for (const m of matches(code, /(?:src|href)\s*=\s*\{?\s*['"`]http:\/\/(?!localhost|127\.0\.0\.1)/)) add('low', 'insecure-url', m.index, 'Loads something over plain http://, which browsers block on secure pages.', 'Use https:// (done automatically for AI-written code).');
  },
];

/** npm packages: unknown ones are flagged; look-alikes of popular ones are blocked. */
function checkPackages(path, code, add) {
  const re = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+)['"]([^'"./][^'"]*)['"]/g;
  for (const m of code.matchAll(re)) {
    const spec = m[1];
    if (/^https?:/.test(spec)) {
      add('high', 'url-import', m.index, `Imports code straight from a URL (${spec.slice(0, 60)}).`, 'Use a normal npm package name.');
      continue;
    }
    const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (KNOWN_PACKAGES.has(pkg)) continue;
    const lookalike = [...KNOWN_PACKAGES].find((known) => pkg.length > 4 && editDistance(pkg, known) <= 2);
    if (lookalike) add('high', 'typosquat', m.index, `Package "${pkg}" looks like a misspelling of "${lookalike}". Fake look-alike packages are a common way to ship malware.`, `Use "${lookalike}".`);
    else add('medium', 'unknown-package', m.index, `Uses the npm package "${pkg}", which isn't on the list of commonly used, trusted packages.`, 'Check the package is legitimate, or remove it.');
  }
}

/**
 * Scan a project's files. Returns:
 *   { status: 'secure' | 'warnings' | 'blocked', counts: { high, medium, low }, findings: [...] }
 */
export function scanFiles(files) {
  const findings = [];
  for (const [path, code] of Object.entries(files || {})) {
    if (typeof code !== 'string') continue;
    const add = (severity, rule, index, message, fix) => findings.push({ severity, rule, file: path, line: lineOf(code, index), message, fix });
    for (const rule of RULES) rule(code, add);
    if (!path.endsWith('.css')) checkPackages(path, code, add);
  }
  // Keep the list readable: one finding per rule per line (several secret
  // patterns can match the same key), and at most 3 of the same rule per file.
  const seen = {};
  const sameLine = new Set();
  const trimmed = findings.filter((f) => {
    const lineKey = `${f.file}:${f.rule}:${f.line}`;
    if (sameLine.has(lineKey)) return false;
    sameLine.add(lineKey);
    const key = `${f.file}:${f.rule}`;
    seen[key] = (seen[key] || 0) + 1;
    return seen[key] <= 3;
  });
  const order = { high: 0, medium: 1, low: 2 };
  trimmed.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of trimmed) counts[f.severity]++;
  const status = counts.high ? 'blocked' : counts.medium ? 'warnings' : 'secure';
  return { status, counts, findings: trimmed };
}

/**
 * Safe automatic fixes applied to AI-written files:
 *  - add rel="noopener noreferrer" to target="_blank" links
 *  - upgrade http:// asset URLs to https://
 */
export function autoFixSecurity(code) {
  let out = code.replace(/<a\b([^>]*?)target\s*=\s*(['"])_blank\2([^>]*)>/g, (tag, before, q, after) => {
    if (/noopener/.test(tag)) return tag;
    // Add to an existing rel="..." or create one.
    if (/\brel\s*=\s*(['"])/.test(tag)) return tag.replace(/\brel\s*=\s*(['"])([^'"]*)\1/, (_m, rq, v) => `rel=${rq}${v} noopener noreferrer${rq}`);
    return `<a${before}target=${q}_blank${q} rel=${q}noopener noreferrer${q}${after}>`;
  });
  out = out.replace(/((?:src|href)\s*=\s*\{?\s*['"`])http:\/\/(?!localhost|127\.0\.0\.1)/g, '$1https://');
  return out;
}
