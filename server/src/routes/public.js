import { Router } from 'express';
import mongoose from 'mongoose';
import { Project } from '../models/Project.js';
import { getSiteHtml } from '../services/siteBuilder.js';
import { escapeHtml } from '../lib/text.js';
import { scanFiles } from '../security/scanner.js';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';

// Published websites and the community gallery: no login needed.
export const siteRouter = Router();
export const communityRouter = Router();

// SECURITY: published sites are AI-written code served from our own domain.
// Defences, in order:
//  1. The security scan runs again on every visit; a site with a red issue is not served.
//  2. A strict Content-Security-Policy (built in siteBuilder.js) with `sandbox`:
//     opaque origin (no cookies / API access), only our exact scripts + trusted CDNs,
//     and no network requests or form posts to anywhere.
//  3. Extra headers: no MIME sniffing, no referrer, no camera/mic/location/payment access.
//  4. Rate limiting so one site can't be hammered.
const siteLimiter = rateLimit({ windowMs: 60_000, limit: config.isTest ? 10_000 : 120, standardHeaders: 'draft-8', legacyHeaders: false });
const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), clipboard-read=()';

siteRouter.get('/:id', siteLimiter, async (req, res) => {
  const notFound = () =>
    res
      .status(404)
      .type('html')
      .send('<!DOCTYPE html><title>Not found</title><p style="font-family:sans-serif">This site is not published.</p>');

  if (!mongoose.isValidObjectId(req.params.id)) return notFound();
  const project = await Project.findOne({ _id: req.params.id, isPublished: true }, { files: 1, name: 1, updatedAt: 1 }).lean();
  if (!project?.files?.length) return notFound();

  const files = Object.fromEntries(project.files.map((f) => [f.path, f.content]));
  if (scanFiles(files).status === 'blocked') {
    return res
      .status(403)
      .type('html')
      .send('<!DOCTYPE html><title>Unavailable</title><p style="font-family:sans-serif">This site is temporarily unavailable because it failed an automatic security check.</p>');
  }

  let site;
  try {
    site = await getSiteHtml(project);
  } catch (err) {
    return res
      .status(500)
      .type('html')
      .send(`<!DOCTYPE html><title>Build error</title><p style="font-family:sans-serif">${escapeHtml(err.message)}</p>`);
  }
  res.setHeader('Content-Security-Policy', site.csp);
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(site.html);
});

communityRouter.get('/', async (_req, res) => {
  const projects = await Project.find(
    { isPublished: true, 'files.0': { $exists: true } },
    { name: 1, initialPrompt: 1, publishedAt: 1, owner: 1 },
  )
    .sort({ publishedAt: -1 })
    .limit(30)
    .populate('owner', 'name')
    .lean();

  res.json({
    projects: projects.map((p) => ({
      _id: p._id,
      name: p.name,
      prompt: p.initialPrompt.slice(0, 200),
      author: p.owner?.name?.split(' ')[0] || 'Someone', // first name only
      publishedAt: p.publishedAt,
    })),
  });
});
