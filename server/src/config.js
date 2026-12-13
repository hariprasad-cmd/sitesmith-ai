// Central place for every setting the server reads from the environment.
// Values come from server/.env (see .env.example) so secrets never live in code.
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const env = process.env;
const isProd = env.NODE_ENV === 'production';
const isTest = env.NODE_ENV === 'test';

let jwtSecret = env.JWT_SECRET;
if (!jwtSecret) {
  if (isProd) throw new Error('JWT_SECRET must be set in production');
  // A fixed fallback is fine for local development only.
  jwtSecret = 'dev-only-secret-change-me';
  if (!isTest) console.warn('[config] JWT_SECRET not set, using an insecure dev secret');
}

const apiKey = env.OPENROUTER_API_KEY?.trim() || '';
// Public address of the app. Render sets RENDER_EXTERNAL_URL automatically.
const publicUrl = env.APP_URL || env.RENDER_EXTERNAL_URL || '';

/**
 * How many proxies sit between the internet and this server, so req.ip is the
 * visitor's address (rate limits are counted per req.ip). Too low and every
 * visitor shares the proxy's address and one bucket; too high and visitors can
 * fake their address with an X-Forwarded-For header. Render runs requests through
 * Cloudflare and two internal load balancers, so it needs 3. Override with
 * TRUST_PROXY (a number, or "false").
 */
function trustProxySetting() {
  const raw = env.TRUST_PROXY?.trim();
  if (raw === 'false' || raw === '0') return false;
  if (raw && /^\d+$/.test(raw)) return Number(raw);
  if (env.RENDER) return 3;
  return isProd ? 1 : false;
}

export const config = {
  port: Number(env.PORT) || 5100,
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27018/ai-website-builder',
  jwtSecret,
  clientOrigin: env.CLIENT_ORIGIN || publicUrl || 'http://localhost:5175',
  isProd,
  isTest,
  trustProxy: trustProxySetting(),

  // "openrouter" = real AI calls; "mock" = canned website, no key needed.
  aiMode: env.AI_MODE || (apiKey ? 'openrouter' : 'mock'),
  mockDelayMs: env.MOCK_DELAY_MS !== undefined ? Number(env.MOCK_DELAY_MS) : 40,
  // How many files the AI writes at the same time (free models rate-limit, so keep it small).
  aiMaxConcurrency: Math.max(1, Number(env.AI_MAX_CONCURRENCY) || 3),
  // Limits for a public demo, so strangers can't use up the free AI quota (0 = no limit).
  dailyAiLimit: Number(env.DAILY_AI_LIMIT) || 0, // AI builds + edits per 24 h, across all users
  userDailyAiLimit: Number(env.USER_DAILY_AI_LIMIT) || 0, // AI builds + edits per 24 h for one account
  maxProjectsPerUser: Number(env.MAX_PROJECTS_PER_USER) || 0,

  openrouter: {
    apiKey,
    baseUrl: env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1', // overridable for tests
    // "openrouter/free" is OpenRouter's router that picks any available free model.
    model: env.OPENROUTER_MODEL || 'openrouter/free',
    // Optional comma-separated backups tried if the main model fails.
    fallbackModels: (env.OPENROUTER_FALLBACK_MODELS || '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean),
    // Optional paid model used when the free model is busy, stalls, errors, or
    // has already produced a bad answer once. Needs credits on the OpenRouter account.
    reliableModel: env.OPENROUTER_RELIABLE_MODEL?.trim() || '',
    appName: 'AI Website Builder',
    appUrl: publicUrl || 'http://localhost:5175',
  },
};
