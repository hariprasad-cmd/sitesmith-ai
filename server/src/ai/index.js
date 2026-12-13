// The rest of the app only talks to these functions. Whether they call
// OpenRouter or the built-in mock is decided by config.aiMode.
import { z } from 'zod';
import { config } from '../config.js';
import { streamChat } from './openrouter.js';
import * as mock from './mock.js';
import { extractCode, extractJson } from './codeValidator.js';
import { parseRevision } from './revisions.js';
import {
  FILE_PLAN_SYSTEM,
  REVISE_SYSTEM,
  buildFileCodeSystem,
  fileUserMessage,
  reviseUserMessage,
} from './prompts.js';
import { FILE_PATH_RE, RESERVED_PATHS, normalizePath } from '../lib/files.js';

export const isMock = () => config.aiMode === 'mock';

async function collectOnce(options, onChunk) {
  let text = '';
  let truncated = false;
  for await (const part of streamChat(options)) {
    if (part.type === 'content') text += part.text;
    if (part.type === 'finish' && part.reason === 'length') truncated = true;
    if (part.type !== 'finish') onChunk(part);
  }
  return { text, truncated };
}

/** Errors worth retrying on the paid model: busy, timed out, or a server error. Not bad keys or credits. */
const isTransient = (err) => !err?.status || err.status === 408 || err.status === 429 || err.status >= 500;

/**
 * Runs a streaming call, forwards chunks to onChunk, returns { text, truncated }.
 * With OPENROUTER_RELIABLE_MODEL set, a free-model call that is busy, stalls or
 * errors is retried once on that model, and `reliable: true` goes straight to it
 * (used when the free model already gave a bad answer once).
 */
export async function collect({ reliable = false, ...options }, onChunk = () => {}) {
  const { reliableModel } = config.openrouter;
  if (reliable && reliableModel) {
    try {
      return await collectOnce({ ...options, model: reliableModel }, onChunk);
    } catch (err) {
      if (err.status !== 402 && err.status !== 404) throw err;
      // No credits or a bad model name on the backup: fall back to the free model.
    }
  }
  try {
    return await collectOnce(options, onChunk);
  } catch (err) {
    if (!reliableModel || !isTransient(err)) throw err;
    try {
      return await collectOnce({ ...options, model: reliableModel }, onChunk);
    } catch (fallbackErr) {
      // No credits or a bad model name on the backup: report the original problem.
      throw fallbackErr.status === 402 || fallbackErr.status === 404 ? err : fallbackErr;
    }
  }
}

// The JSON shape the planning prompt asks for.
const PlanSchema = z.object({
  projectName: z.string().default('My Website'),
  projectDescription: z.string().default(''),
  files: z
    .array(
      z.object({
        path: z.string(),
        description: z.string().default(''),
        exports: z.string().optional().default(''),
        imports: z.array(z.string()).optional().default([]),
      }),
    )
    .min(1),
});

/** Clean up a plan: valid paths only, no duplicates, always App.js + styles.css. */
export function tidyPlan(plan) {
  const seen = new Set();
  const files = [];
  for (const f of plan.files) {
    const path = normalizePath(f.path);
    if (!FILE_PATH_RE.test(path) || RESERVED_PATHS.has(path) || seen.has(path)) continue;
    seen.add(path);
    files.push({ ...f, path });
  }
  if (!seen.has('/App.js'))
    files.unshift({ path: '/App.js', description: 'Main app component', exports: 'default App', imports: ['./styles.css'] });
  if (!seen.has('/styles.css'))
    files.push({ path: '/styles.css', description: 'Global CSS: font import and animations', exports: 'none', imports: [] });
  return { ...plan, files: files.slice(0, 15) };
}

/** Step 1: ask for a JSON file plan. Retries once if the JSON is broken. */
export async function planProject(prompt, onChunk) {
  if (isMock()) return tidyPlan(await mock.planProject(prompt));
  const messages = [
    { role: 'system', content: FILE_PLAN_SYSTEM },
    { role: 'user', content: `Plan a React website for: ${prompt}` },
  ];
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text } = await collect(
      { messages, maxTokens: 4000, temperature: 0.4, timeoutMs: 3 * 60_000, reliable: attempt > 0 },
      onChunk,
    );
    try {
      return tidyPlan(PlanSchema.parse(extractJson(text)));
    } catch (err) {
      lastError = err;
      messages.push({ role: 'assistant', content: text });
      messages.push({ role: 'user', content: `That was not valid JSON (${err.message}). Reply with ONLY the JSON object.` });
    }
  }
  throw Object.assign(new Error(`The AI could not produce a valid file plan (${lastError.message}). Please try again.`), {
    expose: true,
  });
}

/** Step 2: write one file. relatedFiles = already-written files this one imports. */
export async function writeFile({ prompt, file, plan, relatedFiles, previousError }, onChunk) {
  if (isMock()) return mock.writeFile({ prompt, file, plan }, onChunk);
  const { text, truncated } = await collect(
    {
      messages: [
        { role: 'system', content: buildFileCodeSystem(plan, relatedFiles) },
        { role: 'user', content: fileUserMessage(prompt, file, previousError) },
      ],
      maxTokens: 16000, // "thinking" tokens count against this too
      temperature: 0.5,
      timeoutMs: 3 * 60_000, // one file should never take longer; a retry is faster than waiting
      reliable: Boolean(previousError), // the free model already failed this file once
    },
    onChunk,
  );
  if (truncated) throw new Error('your answer was too long and got cut off. Write a shorter, more compact version (fewer items, less repetition)');
  const code = extractCode(text);
  if (!code.trim()) throw new Error('empty file');
  return code;
}

/** Chat edit: returns { summary, ops } (see revisions.js). */
const SITE_WIDE = /\b(colou?rs?|theme|dark|light|font|typography|style|design|layout|spacing|everything|whole|all|entire|responsive|mobile|accent|palette)\b/i;
const STOP = new Set(['make', 'with', 'this', 'that', 'from', 'into', 'more', 'less', 'some', 'section', 'page', 'website', 'site', 'please', 'add', 'change', 'update', 'remove', 'component']);

/**
 * "Manifest + relevant files": send the model only the files a request is
 * about (by name), plus App.js and styles.css, and just the names
 * of the rest. Much smaller prompts make free models far faster. Site-wide
 * requests ("dark theme", "change the font") or no match -> send everything.
 */
export function selectRelevantFiles(files, request) {
  const paths = Object.keys(files);
  if (SITE_WIDE.test(request)) return { relevant: files, otherPaths: [] };
  const words = (request.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w));
  const stem = (w) => w.replace(/(ies|es|s)$/, '');
  const hits = paths.filter((p) => {
    const name = p.split('/').pop().replace(/\.(js|jsx|css)$/, '').toLowerCase();
    return request.includes(p) || words.some((w) => name.includes(stem(w)) || stem(name).includes(stem(w)));
  });
  if (!hits.length) return { relevant: files, otherPaths: [] };
  const keep = new Set([...hits, '/App.js', '/styles.css']);
  const relevant = Object.fromEntries(paths.filter((p) => keep.has(p)).map((p) => [p, files[p]]));
  return { relevant, otherPaths: paths.filter((p) => !keep.has(p)) };
}

export async function reviseProject({ files, history, request, previousErrors }, onChunk) {
  if (isMock()) return mock.reviseProject({ files, request }, onChunk);
  const { relevant, otherPaths } = selectRelevantFiles(files, request);
  const { text, truncated } = await collect(
    {
      messages: [
        { role: 'system', content: REVISE_SYSTEM },
        { role: 'user', content: reviseUserMessage({ files: relevant, otherPaths, history, request, previousErrors }) },
      ],
      maxTokens: 16000,
      temperature: 0.3,
      timeoutMs: 5 * 60_000,
      reliable: Boolean(previousErrors?.length), // the first attempt left errors behind
    },
    onChunk,
  );
  const result = parseRevision(text);
  if (truncated && !result.ops.length) {
    throw Object.assign(new Error('The AI output was cut off. Try a smaller change.'), { expose: true });
  }
  return result;
}
