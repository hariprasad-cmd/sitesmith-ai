import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDB } from './db.js';
import { config } from './config.js';

// Log anything that slips past the route error handler, so it shows up in the
// host's logs instead of disappearing.
process.on('unhandledRejection', (err) => console.error('[server] unhandled promise rejection:', err));
process.on('uncaughtException', (err) => {
  console.error('[server] uncaught exception, exiting:', err);
  process.exit(1);
});

try {
  await connectDB();
} catch (err) {
  console.error(`[db] could not connect: ${err.message}`);
  if (/bad auth|authentication failed/i.test(err.message)) {
    console.error('[db] The username or password in MONGODB_URI is wrong.');
  } else if (/SSL|whitelist|ServerSelection/i.test(`${err.name} ${err.message}`)) {
    console.error("[db] The database refused the connection. On MongoDB Atlas, add 0.0.0.0/0 to the project's IP Access List.");
  }
  process.exit(1);
}

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[server] http://localhost:${config.port}  (AI mode: ${config.aiMode})`);
  if (config.aiMode === 'mock') {
    console.log('[server] No OPENROUTER_API_KEY found, so websites come from the built-in mock.');
  } else {
    console.log(`[server] OpenRouter model: ${config.openrouter.model}`);
  }
});

// Hosts send SIGTERM before replacing the server on a deploy. Stop taking new
// requests, give running AI jobs a moment to finish, then close the database.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down`);
  const force = setTimeout(() => {
    console.error('[server] still busy after 25s, exiting anyway');
    process.exit(1);
  }, 25_000);
  force.unref();
  server.close(async () => {
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
