// Repairs common mistakes in AI-written React files before they are saved.
// Two pitfalls this file deliberately avoids:
//  1. A simple "self-close void tags" regex stops at the ">" inside arrow functions,
//     turning <input onChange={(e) => set(e)}> into broken code. We scan the tag
//     properly instead, skipping over {...} expressions and quoted strings.
//  2. Matching case-insensitively would wrongly self-close a component like
//     <Input>...</Input>. Only lowercase HTML tags are void elements.
import { transform } from 'esbuild';
import { dirname, joinPath, stripExt } from '../lib/files.js';
import { autoFixSecurity } from '../security/scanner.js';

const VOID_ELEMENTS = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'];

/** Take the code out of a reply that may contain ``` fences or chatter around it. */
export function extractCode(text) {
  if (!text) return '';
  const open = text.match(/```[\w-]*[^\n]*\n/);
  if (!open) return text.trim();
  const start = open.index + open[0].length;
  const end = text.indexOf('\n```', start);
  return (end === -1 ? text.slice(start) : text.slice(start, end)).trim();
}

/** Undo double-escaping like "\\n" and className=\"x\" that models sometimes emit. */
export function normalizeContent(content) {
  if (!content) return '';
  let out = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  out = out.replace(/\r\n?/g, '\n');
  const realNewlines = (out.match(/\n/g) || []).length;
  const literalNewlines = (out.match(/\\n/g) || []).length;
  if (literalNewlines > realNewlines) {
    out = out
      .replace(/\\\\n/g, '%%ESCAPED_N%%')
      .replace(/\\n/g, '\n')
      .replace(/%%ESCAPED_N%%/g, '\\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"');
  }
  return out.replace(/(\w+)=\\"([^"]*?)\\"/g, '$1="$2"');
}

/** Self-close <img>, <input>, <br>... by scanning to the real end of each tag. */
export function selfCloseVoidTags(code) {
  const re = new RegExp(`<(${VOID_ELEMENTS.join('|')})(?=[\\s/>])`, 'g');
  let out = '';
  let last = 0;
  let changed = false;
  for (const match of code.matchAll(re)) {
    if (match.index < last) continue;
    let i = match.index + match[0].length;
    let depth = 0;
    let quote = null;
    for (; i < code.length; i++) {
      const ch = code[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === '`') quote = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '>' && depth === 0) break;
    }
    if (i >= code.length) break; // unterminated tag: leave it alone
    const before = code.slice(match.index, i).trimEnd();
    if (!before.endsWith('/')) {
      out += code.slice(last, match.index) + before + ' />';
      last = i + 1;
      changed = true;
    }
  }
  return changed ? out + code.slice(last) : code;
}

/** Rewrite imports that point at the wrong folder, e.g. './Header' when the file is '/components/Header.js'. */
function fixImportPaths(code, filePath, plannedPaths) {
  const warnings = [];
  const dir = dirname(filePath);
  const planned = plannedPaths.map((p) => stripExt(p));
  const fixed = code.replace(/(from\s+['"]|import\s+['"])(\.[^'"]*)(['"])/g, (match, prefix, spec, suffix) => {
    const target = stripExt(joinPath(dir, spec));
    if (planned.includes(target)) return match;
    const name = target.split('/').pop();
    const found = plannedPaths.find((p) => stripExt(p).split('/').pop() === name);
    if (!found) return match;
    let rel = relativePath(dir, found);
    if (!/\.(js|jsx|css)$/.test(spec)) rel = stripExt(rel);
    warnings.push(`${filePath}: import '${spec}' corrected to '${rel}'`);
    return `${prefix}${rel}${suffix}`;
  });
  return { code: fixed, warnings };
}

function relativePath(fromDir, toPath) {
  const from = fromDir.split('/').filter(Boolean);
  const to = toPath.split('/').filter(Boolean);
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  const up = from.length - common;
  const rel = [...Array(up).fill('..'), ...to.slice(common)].join('/');
  return up === 0 ? `./${rel}` : rel;
}

/**
 * Validate and auto-fix one file. Returns { code, warnings }.
 * `plannedPaths` (all file paths in the project) lets us fix wrong import paths.
 */
export function validateAndFixCode(rawCode, filePath, { plannedPaths } = {}) {
  const warnings = [];
  let code = normalizeContent(rawCode).replace(/^```[\w-]*\n?/, '').replace(/\n?```\s*$/, '');

  if (filePath.endsWith('.css')) return { code: `${code.trim()}\n`, warnings };

  if (/(<[a-z][^>]*?)\bclass=/.test(code)) {
    code = code.replace(/(<[a-z][^>]*?)\bclass=/g, '$1className=');
    warnings.push(`${filePath}: class= changed to className=`);
  }
  if (/(<label[^>]*?)\bfor=/.test(code)) {
    code = code.replace(/(<label[^>]*?)\bfor=/g, '$1htmlFor=');
    warnings.push(`${filePath}: for= changed to htmlFor=`);
  }

  const closed = selfCloseVoidTags(code);
  if (closed !== code) {
    code = closed;
    warnings.push(`${filePath}: self-closed void tags`);
  }

  if (/<!--[\s\S]*?-->/.test(code)) {
    code = code.replace(/<!--[\s\S]*?-->/g, '');
    warnings.push(`${filePath}: removed HTML comments`);
  }

  // TypeScript that slips in: `: React.FC`, `(props: any)`
  code = code.replace(/:\s*React\.FC(?:<[^>]*>)?\s*=/g, ' =');
  code = code.replace(/(\([^)]*?)\s*:\s*(?:string|number|boolean|any|object|void)\s*([,)])/g, '$1$2');

  // Exactly one default export.
  if (!/export\s+default\s+/.test(code)) {
    const name = code.match(/^function\s+([A-Z]\w*)\s*\(/m)?.[1] || code.match(/^const\s+([A-Z]\w*)\s*=/m)?.[1];
    if (name) {
      const named = new RegExp(`export\\s+(function|const)\\s+${name}\\b`);
      code = named.test(code)
        ? code.replace(named, `export default $1 ${name}`)
        : `${code.trimEnd()}\n\nexport default ${name};\n`;
      warnings.push(`${filePath}: added missing default export ${name}`);
    }
  }

  if (/<[A-Za-z]/.test(code) && !/import\s+React\b/.test(code)) {
    code = `import React from 'react';\n${code}`;
    warnings.push(`${filePath}: added React import`);
  }

  if (plannedPaths?.length) {
    const result = fixImportPaths(code, filePath, plannedPaths);
    code = result.code;
    warnings.push(...result.warnings);
  }

  // Safe security fixes: rel="noopener noreferrer" on new-tab links, https:// for assets.
  const secured = autoFixSecurity(code);
  if (secured !== code) {
    code = secured;
    warnings.push(`${filePath}: applied automatic security fixes`);
  }

  return { code: `${code.trim()}\n`, warnings };
}

/** Pull a JSON object out of a reply (handles ``` fences, chatter and trailing commas). */
export function extractJson(text) {
  if (!text) throw new Error('empty reply');
  const body = extractCode(text);
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object found');
  const raw = body.slice(start, end + 1);
  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')); // trailing commas
  }
}

/**
 * Parse a file with esbuild (without running it). Returns null if the syntax is
 * valid, otherwise a short message like "Unexpected '·' (line 272: ...)".
 * Catches broken files on the server before they ever reach the preview.
 */
export async function checkSyntax(code, filePath) {
  try {
    await transform(code, { loader: filePath.endsWith('.css') ? 'css' : 'jsx', logLevel: 'silent' });
    return null;
  } catch (err) {
    const first = err.errors?.[0];
    if (!first) return err.message;
    const where = first.location ? ` (line ${first.location.line}: ${first.location.lineText.trim().slice(0, 80)})` : '';
    return `${first.text}${where}`;
  }
}
