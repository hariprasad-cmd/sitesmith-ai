import { createApp } from './app.js';
import { connectDB } from './db.js';
import { config } from './config.js';

await connectDB();
const app = createApp();
app.listen(config.port, () => {
  console.log(`[server] http://localhost:${config.port}  (AI mode: ${config.aiMode})`);
  if (config.aiMode === 'mock') {
    console.log('[server] No OPENROUTER_API_KEY found, so websites come from the built-in mock.');
  } else {
    console.log(`[server] OpenRouter model: ${config.openrouter.model}`);
  }
});
