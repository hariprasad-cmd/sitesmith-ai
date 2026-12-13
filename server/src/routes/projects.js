import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { Project } from '../models/Project.js';
import { Version } from '../models/Version.js';
import { AiJob } from '../models/AiJob.js';
import { HttpError } from '../middleware/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { openStream } from '../lib/sse.js';
import { nameFromPrompt } from '../lib/text.js';
import { checkFileMap, findBrokenImports, mapToFiles } from '../lib/files.js';
import { buildSiteHtml } from '../services/siteBuilder.js';
import { scanFiles } from '../security/scanner.js';
import { claimProject, runInitialGeneration, runUpdate } from '../services/generation.js';
import { isMock } from '../ai/index.js';
import { config } from '../config.js';

const router = Router();
router.use(requireAuth); // every route below needs a logged-in user

// Free models have tight limits; this also protects against runaway clicking.
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: config.isTest ? 1000 : 40,
  keyGenerator: (req) => req.userId,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'You have reached the hourly AI limit. Please try again later.' },
});

const createSchema = z.object({
  prompt: z.string().trim().min(10, 'Describe your website in at least 10 characters').max(2000),
});
const renameSchema = z.object({ name: z.string().trim().min(1).max(80) });
const chatSchema = z.object({
  message: z.string().trim().min(2, 'Tell the AI what to change').max(2000),
});
const filesSchema = z.object({ files: z.record(z.string(), z.string()) });

const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_LIMIT_MESSAGE = 'This demo has reached its free AI limit for today. Please come back tomorrow.';
const USER_LIMIT_MESSAGE = 'You have used your AI builds for today. Please come back tomorrow.';

/** Count AI jobs started in the last 24 hours (optionally for one user). */
function aiJobsToday(userId) {
  const filter = { createdAt: { $gt: new Date(Date.now() - DAY_MS) } };
  if (userId) filter.user = userId;
  return AiJob.countDocuments(filter);
}

/** Early, read-only check: refuse work when today's quota is already used up. */
async function checkDailyAiLimit(userId) {
  if (config.dailyAiLimit && (await aiJobsToday()) >= config.dailyAiLimit) {
    throw new HttpError(429, DAILY_LIMIT_MESSAGE);
  }
  if (config.userDailyAiLimit && (await aiJobsToday(userId)) >= config.userDailyAiLimit) {
    throw new HttpError(429, USER_LIMIT_MESSAGE);
  }
}

/**
 * Record an AI job against the quotas before it starts. The row is written
 * first and counted second, so two requests racing for the last slot can't
 * both get in. The row stays even if the job fails or the project is deleted.
 */
async function reserveAiJob(userId, projectId, kind) {
  const job = await AiJob.create({ user: userId, project: projectId, kind });
  const overGlobal = config.dailyAiLimit && (await aiJobsToday()) > config.dailyAiLimit;
  const overUser = !overGlobal && config.userDailyAiLimit && (await aiJobsToday(userId)) > config.userDailyAiLimit;
  if (overGlobal || overUser) {
    await AiJob.deleteOne({ _id: job._id });
    throw new HttpError(429, overGlobal ? DAILY_LIMIT_MESSAGE : USER_LIMIT_MESSAGE);
  }
  return job;
}

const publishSchema = z.object({ published: z.boolean() });

/** Load a project that belongs to the current user, or 404. */
async function findOwned(req, projection) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Project not found');
  const project = await Project.findOne({ _id: req.params.id, owner: req.userId }, projection);
  if (!project) throw new HttpError(404, 'Project not found');
  return project;
}

// List the user's projects (without the heavy code and chat).
router.get('/', async (req, res) => {
  const projects = await Project.find({ owner: req.userId }, { files: 0, messages: 0, plan: 0 })
    .sort({ updatedAt: -1 })
    .lean();
  res.json({ projects, aiMode: isMock() ? 'mock' : 'openrouter' });
});

// Create a project from a prompt. Generation starts separately via /generate.
router.post('/', async (req, res) => {
  const { prompt } = createSchema.parse(req.body);
  if (config.maxProjectsPerUser && (await Project.countDocuments({ owner: req.userId })) >= config.maxProjectsPerUser) {
    throw new HttpError(403, `This demo allows ${config.maxProjectsPerUser} projects per account. Delete one to create another.`);
  }
  await checkDailyAiLimit(req.userId);
  const project = await Project.create({
    owner: req.userId,
    name: nameFromPrompt(prompt),
    initialPrompt: prompt,
    messages: [{ role: 'user', content: prompt }],
  });
  res.status(201).json({ project });
});

router.get('/:id', async (req, res) => {
  const project = await findOwned(req);
  res.json({ project, aiMode: isMock() ? 'mock' : 'openrouter' });
});

router.patch('/:id', async (req, res) => {
  const { name } = renameSchema.parse(req.body);
  const project = await findOwned(req, { files: 0, messages: 0 });
  project.name = name;
  await project.save();
  res.json({ project });
});

router.delete('/:id', async (req, res) => {
  const project = await findOwned(req, { _id: 1 });
  await Promise.all([Project.deleteOne({ _id: project._id }), Version.deleteMany({ project: project._id })]);
  res.status(204).end();
});

// --- AI endpoints (stream progress with Server-Sent Events) ---

router.post('/:id/generate', aiLimiter, async (req, res) => {
  const existing = await findOwned(req, { 'files.path': 1, status: 1 });
  if (existing.files.length) throw new HttpError(409, 'This project is already built. Use the chat to change it.');

  const job = await reserveAiJob(req.userId, existing._id, 'generate');
  const project = await claimProject(existing._id, req.userId);
  if (!project) {
    await AiJob.deleteOne({ _id: job._id }); // nothing ran, so give the slot back
    throw new HttpError(409, 'This project is already being generated');
  }

  const stream = openStream(res);
  await runInitialGeneration(project, stream);
  stream.end();
});

router.post('/:id/chat', aiLimiter, async (req, res) => {
  const { message } = chatSchema.parse(req.body);
  const existing = await findOwned(req, { 'files.path': 1 });
  if (!existing.files.length) throw new HttpError(409, 'Generate the website first');

  const job = await reserveAiJob(req.userId, existing._id, 'chat');
  const project = await claimProject(existing._id, req.userId);
  if (!project) {
    await AiJob.deleteOne({ _id: job._id }); // nothing ran, so give the slot back
    throw new HttpError(409, 'The AI is still working on your last request');
  }

  const stream = openStream(res);
  await runUpdate(project, message, stream);
  stream.end();
});

// --- Manual editing and versions ---

router.put('/:id/files', async (req, res) => {
  const { files } = filesSchema.parse(req.body);
  const problem = checkFileMap(files);
  if (problem) throw new HttpError(400, problem);
  const project = await findOwned(req);
  if (project.status === 'generating') throw new HttpError(409, 'Wait for the AI to finish before saving');
  project.files = mapToFiles(files);
  project.version += 1;
  project.status = 'ready';
  await project.save();
  await Version.create({ project: project._id, files: project.files, label: 'Manual code edit', source: 'manual' });
  // Warn (but still save) about imports that point at missing files.
  const warnings = findBrokenImports(files).map((b) => `${b.from} imports '${b.specifier}', which does not exist`);
  res.json({ project, warnings });
});

router.get('/:id/versions', async (req, res) => {
  const project = await findOwned(req, { _id: 1 });
  const versions = await Version.find({ project: project._id }, { files: 0 })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.json({ versions });
});

router.post('/:id/versions/:versionId/restore', async (req, res) => {
  const project = await findOwned(req);
  if (project.status === 'generating') throw new HttpError(409, 'Wait for the AI to finish first');
  if (!mongoose.isValidObjectId(req.params.versionId)) throw new HttpError(404, 'Version not found');
  const version = await Version.findOne({ _id: req.params.versionId, project: project._id });
  if (!version) throw new HttpError(404, 'Version not found');

  project.files = version.files;
  project.version += 1;
  project.status = 'ready';
  await project.save();
  const when = version.createdAt.toISOString().slice(0, 16).replace('T', ' ');
  await Version.create({
    project: project._id,
    files: version.files,
    label: `Restored version from ${when} UTC`,
    source: 'restore',
  });
  res.json({ project });
});

// --- Publishing ---

router.post('/:id/publish', async (req, res) => {
  const { published } = publishSchema.parse(req.body);
  const project = await findOwned(req, { messages: 0 });
  if (published && !project.files.length) throw new HttpError(400, 'Generate the website before publishing');
  if (published) {
    const scan = scanFiles(project.fileMap());
    if (scan.status === 'blocked') {
      const high = scan.findings.filter((f) => f.severity === 'high');
      throw new HttpError(
        422,
        `Publishing is blocked by ${high.length} security issue${high.length > 1 ? 's' : ''}. Fix ${high.length > 1 ? 'them' : 'it'} first.`,
        high,
      );
    }
  }
  // Build once now so code errors show up here instead of on the public page.
  if (published) await buildSiteHtml({ files: project.fileMap(), title: project.name });
  project.isPublished = published;
  project.publishedAt = published ? new Date() : null;
  await project.save();
  res.json({ project: { _id: project._id, isPublished: project.isPublished, publishedAt: project.publishedAt } });
});

export default router;
