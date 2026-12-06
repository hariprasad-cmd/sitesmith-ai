// Parse and apply the AI's chat-edit reply (see REVISE_SYSTEM in prompts.js).
// Applying tries an exact search/replace first, then a whitespace-tolerant line
// match. It is all-or-nothing: if any edit fails, nothing changes and we report why
// (half-applied edits leave a project in a state nobody asked for).
import { normalizePath } from '../lib/files.js';
import { extractCode } from './codeValidator.js';

const trimBlock = (s) => s.replace(/^\n/, '').replace(/\n\s*$/, '');

/** Unwrap content that the model put inside ``` fences. */
function unfence(s) {
  return /^\s*```/.test(s) ? extractCode(s) : trimBlock(s);
}

/** Returns { summary, ops: [{ op: 'update'|'write'|'delete', path, search?, replace?, content? }] } */
export function parseRevision(text) {
  const ops = [];
  const summary = text.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1]?.trim() || null;
  // One combined regex keeps the operations in the order the model wrote them.
  const re =
    /<edit\s+path=["']([^"']+)["']\s*>\s*<search>([\s\S]*?)<\/search>\s*<replace>([\s\S]*?)<\/replace>\s*<\/edit>|<file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/file>|<delete\s+path=["']([^"']+)["']\s*\/?>(?:\s*<\/delete>)?/gi;
  for (const m of text.matchAll(re)) {
    if (m[1]) ops.push({ op: 'update', path: normalizePath(m[1]), search: trimBlock(m[2]), replace: trimBlock(m[3]) });
    else if (m[4]) ops.push({ op: 'write', path: normalizePath(m[4]), content: unfence(m[5]) });
    else if (m[6]) ops.push({ op: 'delete', path: normalizePath(m[6]) });
  }
  return { summary, ops };
}

const normalizeLine = (line) => line.replace(/\s+/g, ' ').trim();

/** Replace `search` in `content`; returns null if it can't be found exactly once. */
export function searchReplace(content, search, replace) {
  if (!search.trim()) return null;
  const first = content.indexOf(search);
  if (first !== -1) {
    if (content.indexOf(search, first + 1) !== -1) return null; // ambiguous
    return content.slice(0, first) + replace + content.slice(first + search.length);
  }
  // Fallback: compare line by line ignoring indentation / extra spaces.
  const lines = content.split('\n');
  const want = search.split('\n').map(normalizeLine).filter((l, i, a) => l || (i > 0 && i < a.length - 1));
  if (!want.length) return null;
  const hits = [];
  for (let i = 0; i <= lines.length - want.length; i++) {
    if (want.every((w, j) => normalizeLine(lines[i + j]) === w)) hits.push(i);
  }
  if (hits.length !== 1) return null;
  const i = hits[0];
  return [...lines.slice(0, i), replace, ...lines.slice(i + want.length)].join('\n');
}

/** Apply ops to a copy of the file map. Returns { files, changed: Set, errors: [] }. */
export function applyOperations(currentFiles, ops) {
  const files = { ...currentFiles };
  const changed = new Set();
  const errors = [];
  for (const op of ops) {
    if (op.op === 'write') {
      if (!op.content?.trim()) errors.push(`${op.path}: file content is empty`);
      else {
        files[op.path] = op.content;
        changed.add(op.path);
      }
    } else if (op.op === 'update') {
      if (files[op.path] === undefined) {
        errors.push(`${op.path}: file does not exist (use <file> to create it)`);
        continue;
      }
      const next = searchReplace(files[op.path], op.search, op.replace);
      if (next === null) errors.push(`${op.path}: the <search> text was not found exactly once`);
      else {
        files[op.path] = next;
        changed.add(op.path);
      }
    } else if (op.op === 'delete') {
      if (op.path === '/App.js') errors.push('/App.js cannot be deleted');
      else if (files[op.path] === undefined) errors.push(`${op.path}: cannot delete, file does not exist`);
      else {
        delete files[op.path];
        changed.add(op.path);
      }
    }
  }
  return { files, changed, errors };
}
