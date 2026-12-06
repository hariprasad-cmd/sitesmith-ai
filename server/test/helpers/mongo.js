// Starts a throwaway MongoDB just for the tests, using the `mongod` binary on
// your PATH and a temp folder. Your real database is never touched.
// Set TEST_MONGODB_URI to use an existing server instead.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export async function startTestMongo() {
  if (process.env.TEST_MONGODB_URI) return { uri: process.env.TEST_MONGODB_URI, stop: async () => {} };

  const dbPath = mkdtempSync(path.join(tmpdir(), 'aiwb-test-db-'));
  const port = await freePort();
  const child = spawn('mongod', ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--quiet'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('mongod did not start within 20s')), 20000);
    child.on('error', (err) =>
      reject(new Error(`Could not start mongod (${err.message}). Install MongoDB or set TEST_MONGODB_URI.`)),
    );
    child.stdout.on('data', (d) => {
      if (/Waiting for connections/i.test(String(d))) {
        clearTimeout(timer);
        resolve();
      }
    });
  });

  return {
    uri: `mongodb://127.0.0.1:${port}/ai-website-builder-test`,
    stop: async () => {
      child.kill('SIGTERM');
      await new Promise((r) => child.once('exit', r));
      rmSync(dbPath, { recursive: true, force: true });
    },
  };
}
