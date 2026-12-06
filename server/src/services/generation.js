// The heart of the app: the step-by-step AI pipelines.
//
// Each pipeline reports progress through `stream.send(event, data)`:
//   steps    -> the list of steps (all "pending") so the UI can draw them
//   step     -> { id, status: 'active' | 'done' | 'error' }
//   plan     -> { projectName, files: [{ path, description }] }   (first build only)
//   file     -> { path, status: 'active' | 'done' | 'error', chars? }
//   message  -> a new chat bubble { role, content, kind }
//   token    -> { text } raw AI output while editing (shown live)
//   thinking -> {} the model is reasoning (no visible output yet)
//   done     -> { project } final saved project
//   error    -> { message }
//
// If the user closes the tab, stream.send() quietly does nothing and the job
// still finishes and saves, so coming back later shows the result.
import { config } from '../config.js';
import { Project } from '../models/Project.js';
import { Version } from '../models/Version.js';
import * as ai from '../ai/index.js';
import { checkSyntax, validateAndFixCode } from '../ai/codeValidator.js';
import { applyOperations } from '../ai/revisions.js';
import { checkFileMap, findBrokenImports, mapToFiles, resolveImport } from '../lib/files.js';
import { pMap } from '../lib/pmap.js';
import { scanFiles } from '../security/scanner.js';

const LOCK_STALE_MS = 10 * 60 * 1000;

/**
 * Atomically mark a project as "generating". Returns null if another job holds
 * the lock. A lock older than 10 minutes is treated as abandoned (e.g. the
 * server crashed mid-job).
 */
export function claimProject(projectId, ownerId) {
  const stale = new Date(Date.now() - LOCK_STALE_MS);
  return Project.findOneAndUpdate(
    {
      _id: projectId,
      owner: ownerId,
      $or: [{ status: { $ne: 'generating' } }, { generatingSince: { $lt: stale } }],
    },
    { status: 'generating', generatingSince: new Date(), lastError: null },
    { new: true },
  );
}

class GenerationError extends Error {
  constructor(message) {
    super(message);
    this.expose = true;
  }
}

function stepper(stream, steps) {
  stream.send('steps', steps.map((s) => ({ ...s, status: 'pending' })));
  let current = null;
  return {
    start(id) {
      current = id;
      stream.send('step', { id, status: 'active' });
    },
    done(id) {
      stream.send('step', { id, status: 'done' });
    },
    fail() {
      if (current) stream.send('step', { id: current, status: 'error' });
    },
  };
}

/** Forwards "thinking" pings (at most once a second) and optionally raw tokens. */
function chunkForwarder(stream, { tokens = false, onContent } = {}) {
  let lastThinking = 0;
  return (part) => {
    if (part.type === 'content') {
      onContent?.(part.text);
      if (tokens) stream.send('token', { text: part.text });
    } else if (part.type === 'reasoning' && Date.now() - lastThinking > 1000) {
      lastThinking = Date.now();
      stream.send('thinking', {});
    }
  };
}

function addMessage(project, stream, message) {
  project.messages.push(message);
  stream.send('message', project.messages.at(-1).toJSON());
}

async function fail(project, stream, steps, err) {
  steps.fail();
  const message = err.expose || err.status ? err.message : 'Something went wrong while generating.';
  if (!err.status && !err.expose) console.error('[generation]', err);
  project.status = project.files.length ? 'ready' : 'error';
  project.generatingSince = null;
  project.lastError = message;
  addMessage(project, stream, { role: 'assistant', content: message, kind: 'error' });
  await project.save();
  stream.send('error', { message });
}

const placeholderFor = (path, description) =>
  path.endsWith('.css')
    ? `/* ${description} (could not be generated, ask the AI to recreate it) */\n`
    : `import React from 'react';\n\n// This file could not be generated. Ask the AI to recreate it.\n// Purpose: ${description}\nexport default function Placeholder() {\n  return <div className='p-8 text-center text-zinc-400'>This section failed to generate. Ask the AI to recreate it.</div>;\n}\n`;

/** First build: plan -> write files in parallel -> check -> save. */
export async function runInitialGeneration(project, stream) {
  const steps = stepper(stream, [
    { id: 'plan', label: 'Planning the file structure' },
    { id: 'files', label: 'Writing React components' },
    { id: 'check', label: 'Checking imports and exports' },
    { id: 'save', label: 'Saving first version' },
  ]);

  try {
    // 1. Plan
    steps.start('plan');
    const plan = await ai.planProject(project.initialPrompt, chunkForwarder(stream));
    project.plan = plan.files.map(({ path, description }) => ({ path, description }));
    project.generatedPaths = [];
    project.description = plan.projectDescription.slice(0, 500);
    addMessage(project, stream, {
      role: 'assistant',
      kind: 'plan',
      content: `${plan.projectName}: ${plan.projectDescription}\n\n${plan.files.map((f) => `${f.path} - ${f.description}`).join('\n')}`,
    });
    await project.save();
    stream.send('plan', { projectName: plan.projectName, files: project.plan });
    steps.done('plan');

    // 2. Files, several at once. Failed files get up to 2 retry rounds.
    steps.start('files');
    const plannedPaths = plan.files.map((f) => f.path);
    const written = {};
    let pending = [...plan.files];
    const lastError = {}; // why each file failed last time; sent back to the AI on retry
    for (let round = 0; round < 3 && pending.length; round++) {
      if (round > 0) await new Promise((r) => setTimeout(r, config.isTest ? 0 : 3000)); // ease off rate limits
      const results = await pMap(
        pending,
        async (file) => {
          stream.send('file', { path: file.path, status: 'active' });
          let chars = 0;
          let lastReport = 0;
          const onChunk = chunkForwarder(stream, {
            onContent: (t) => {
              chars += t.length;
              if (Date.now() - lastReport > 400) {
                lastReport = Date.now();
                stream.send('file', { path: file.path, status: 'active', chars });
              }
            },
          });
          try {
            // Give the model the code of files this one imports, if they're already written.
            const relatedFiles = {};
            for (const spec of file.imports || []) {
              const hit = resolveImport(written, file.path, spec);
              if (hit && !hit.endsWith('.css')) relatedFiles[hit] = written[hit];
            }
            const raw = await ai.writeFile(
              { prompt: project.initialPrompt, file, plan: plan.files, relatedFiles, previousError: lastError[file.path] },
              onChunk,
            );
            const { code } = validateAndFixCode(raw, file.path, { plannedPaths });
            // Parse it now, so a broken file is regenerated instead of reaching the preview.
            const syntaxError = await checkSyntax(code, file.path);
            if (syntaxError) throw new Error(`syntax error: ${syntaxError}`);
            written[file.path] = code;
            await Project.updateOne({ _id: project._id }, { $addToSet: { generatedPaths: file.path } });
            stream.send('file', { path: file.path, status: 'done', chars: code.length });
            return null;
          } catch (err) {
            stream.send('file', { path: file.path, status: 'error' });
            if (err.status === 401 || err.status === 402) throw err; // retrying won't help
            lastError[file.path] = err.message.slice(0, 300);
            if (!config.isTest) console.warn(`[generation] ${file.path} failed (round ${round + 1}): ${err.message}`);
            return file;
          }
        },
        { concurrency: config.aiMaxConcurrency },
      );
      pending = results.filter(Boolean);
    }
    if (!written['/App.js']) throw new GenerationError('The AI could not write /App.js. Please try again.');
    const failed = pending.map((f) => f.path);
    for (const f of pending) written[f.path] = placeholderFor(f.path, f.description);
    steps.done('files');

    // 3. Cross-file check: every local import must point at a real file.
    steps.start('check');
    const broken = findBrokenImports(written);
    for (const { specifier, from } of broken) {
      const path = `/components/${specifier.split('/').pop().replace(/\.(js|jsx)$/, '')}.js`;
      if (!specifier.endsWith('.css') && !written[path]) written[path] = placeholderFor(path, `imported by ${from}`);
    }
    const stillBroken = findBrokenImports(written);
    if (stillBroken.length) {
      throw new GenerationError(
        `The AI wrote imports that point to missing files: ${stillBroken.map((b) => `${b.from} -> ${b.specifier}`).join(', ')}`,
      );
    }
    const problem = checkFileMap(written);
    if (problem) throw new GenerationError(`The generated project is invalid: ${problem}`);
    steps.done('check');

    // 4. Save
    steps.start('save');
    project.files = mapToFiles(written);
    project.version = 1;
    project.status = 'ready';
    project.generatingSince = null;
    project.generatedPaths = Object.keys(written);
    await Version.create({ project: project._id, files: project.files, label: 'First version', source: 'ai' });
    addMessage(project, stream, {
      role: 'assistant',
      content: failed.length
        ? `Your website is ready, but ${failed.join(', ')} could not be generated and has a placeholder. Ask me to recreate it.`
        : `Your website is ready! I created ${Object.keys(written).length} files. Ask me for changes, or edit the code yourself in the Code tab.`,
    });
    await project.save();
    steps.done('save');

    stream.send('done', { project: project.toJSON() });
  } catch (err) {
    await fail(project, stream, steps, err);
  }
}

/** Try to apply the AI's operations; returns { files, changed } or { errors }. */
async function applyAndCheck(currentFiles, ops) {
  const { files, changed, errors } = applyOperations(currentFiles, ops);
  if (errors.length) return { errors };
  const plannedPaths = Object.keys(files);
  const syntaxErrors = [];
  for (const path of changed) {
    if (files[path] === undefined) continue;
    files[path] = validateAndFixCode(files[path], path, { plannedPaths }).code;
    const syntaxError = await checkSyntax(files[path], path);
    if (syntaxError) syntaxErrors.push(`${path} has a syntax error after your edit: ${syntaxError}`);
  }
  if (syntaxErrors.length) return { errors: syntaxErrors };
  const problem = checkFileMap(files);
  if (problem) return { errors: [problem] };
  const broken = findBrokenImports(files);
  if (broken.length) return { errors: broken.map((b) => `${b.from} imports '${b.specifier}', which does not exist`) };
  return { files, changed };
}

/** Agent chat: change the existing files to match the user's request. */
export async function runUpdate(project, request, stream) {
  const steps = stepper(stream, [
    { id: 'read', label: 'Reading your request' },
    { id: 'code', label: 'Editing the code' },
    { id: 'check', label: 'Checking the changes' },
    { id: 'save', label: 'Saving new version' },
  ]);

  try {
    steps.start('read');
    const history = project.messages
      .filter((m) => m.kind === 'text')
      .slice(-4)
      .map((m) => ({ role: m.role, content: m.content }));
    addMessage(project, stream, { role: 'user', content: request });
    await project.save();
    steps.done('read');

    steps.start('code');
    const current = project.fileMap();
    let result = await ai.reviseProject({ files: current, history, request }, chunkForwarder(stream, { tokens: true }));
    steps.done('code');

    steps.start('check');
    if (!result.ops.length) {
      // Nothing to change (e.g. a question, or the mock's limits): just reply.
      steps.done('check');
      steps.done('save');
      project.status = 'ready';
      project.generatingSince = null;
      addMessage(project, stream, { role: 'assistant', content: result.summary || "I couldn't work out what to change. Could you rephrase that?" });
      await project.save();
      return stream.send('done', { project: project.toJSON() });
    }

    let applied = await applyAndCheck(current, result.ops);
    // Don't trust the model's own summary: re-scan the result. If a security fix left
    // blockers behind, or the edit introduced new ones, that counts as a failed attempt.
    let securityIssues = applied.errors ? [] : securityProblems(current, applied.files, request);
    if (applied.errors || securityIssues.length) {
      // One automatic retry, telling the model exactly what went wrong.
      stream.send('token', { text: '\n\n[Checking found problems, asking the AI to fix them…]\n\n' });
      const previousErrors = applied.errors || securityIssues.map(describeFinding);
      const retry = await ai.reviseProject({ files: current, history, request, previousErrors }, chunkForwarder(stream, { tokens: true }));
      const retried = retry.ops.length ? await applyAndCheck(current, retry.ops) : { errors: ['no changes returned'] };
      if (!retried.errors) {
        result = retry;
        applied = retried;
      } else if (applied.errors) {
        if (!config.isTest) console.warn('[generation] chat edit could not be applied:', retried.errors);
        throw new GenerationError(`I couldn't apply that change, so nothing was modified. (${retried.errors.slice(0, 3).join('; ')})`);
      }
      securityIssues = securityProblems(current, applied.files, request);
    }
    steps.done('check');

    steps.start('save');
    let summary = result.summary || `Updated ${[...applied.changed].join(', ')}.`;
    if (securityIssues.length) {
      // Report what the scanner actually sees, not just what the model claims.
      summary += `\n\nSecurity check: ${securityIssues.length} blocking issue${securityIssues.length > 1 ? 's' : ''} still remain${securityIssues.length > 1 ? '' : 's'}: ${securityIssues
        .map((f) => `${f.file} line ${f.line} (${f.rule})`)
        .join(', ')}. Publishing stays blocked until ${securityIssues.length > 1 ? 'they are' : 'it is'} fixed.`;
    }
    project.files = mapToFiles(applied.files);
    project.version += 1;
    project.status = 'ready';
    project.generatingSince = null;
    await Version.create({ project: project._id, files: project.files, label: summary.slice(0, 200), source: 'ai' });
    addMessage(project, stream, { role: 'assistant', content: summary });
    await project.save();
    steps.done('save');

    stream.send('done', { project: project.toJSON() });
  } catch (err) {
    await fail(project, stream, steps, err);
  }
}

const describeFinding = (f) => `${f.file} line ${f.line}: ${f.message} Fix: ${f.fix}`;

/**
 * Blocking security findings an edit is responsible for: any that remain after a
 * "fix the security issues" request, or new ones the edit introduced.
 */
function securityProblems(before, after, request) {
  const high = (files) => scanFiles(files).findings.filter((f) => f.severity === 'high');
  const afterHigh = high(after);
  if (/security issue/i.test(request)) return afterHigh;
  const existing = new Set(high(before).map((f) => `${f.file}:${f.rule}`));
  return afterHigh.filter((f) => !existing.has(`${f.file}:${f.rule}`));
}
