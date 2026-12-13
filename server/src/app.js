// Builds the Express app. Kept separate from index.js so tests can import the
// app without starting a real server or connecting to a database.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import authRouter from './routes/auth.js';
import projectsRouter from './routes/projects.js';
import { communityRouter, siteRouter } from './routes/public.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { isMock } from './ai/index.js';

export function createApp() {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', config.trustProxy); // real client IPs behind proxies (see config.js)

  // Helmet sets safe HTTP headers. Its default Content-Security-Policy is off
  // because the builder previews AI sites (CDN scripts, inline Babel) in an
  // iframe that would inherit it; that iframe is sandboxed instead.
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Render's health check uses this; report unhealthy if the database link drops.
  app.get('/api/health', (_req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    res.status(dbUp ? 200 : 503).json({ ok: dbUp, aiMode: isMock() ? 'mock' : 'openrouter' });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api/community', communityRouter);
  app.use('/site', siteRouter);
  app.use('/api', notFound);

  // In production one server hosts both the API and the built React app.
  if (config.isProd) {
    const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
    app.use(express.static(dist));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
