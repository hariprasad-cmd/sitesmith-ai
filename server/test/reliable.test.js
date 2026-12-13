// Tests the paid "reliable model" backup against a fake OpenRouter server that
// answers differently depending on which model was asked for.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const FREE = 'openrouter/free';
const PAID = 'test/paid-model';
let behaviour = {}; // model -> 'ok' | 429 | 402 | 'stall'
let calls = [];
let server;

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const { model } = JSON.parse(body);
      calls.push(model);
      const mode = behaviour[model] ?? 'ok';
      if (typeof mode === 'number') {
        res.writeHead(mode, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: `status ${mode}`, code: mode } }));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `from ${model}` }, finish_reason: 'stop' }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.NODE_ENV = 'test';
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.AI_MODE = 'openrouter';
  process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.OPENROUTER_RELIABLE_MODEL = PAID;
});

after(() => server.close());

const run = async (opts = {}) => {
  const { collect } = await import('../src/ai/index.js');
  calls = [];
  return collect({ messages: [{ role: 'user', content: 'hi' }], ...opts });
};

test('uses the free model when it works', async () => {
  behaviour = {};
  assert.equal((await run()).text, `from ${FREE}`);
  assert.deepEqual(calls, [FREE]);
});

test('free model busy (429) -> retried once on the paid model', async () => {
  behaviour = { [FREE]: 429 };
  assert.equal((await run()).text, `from ${PAID}`);
  assert.deepEqual(calls, [FREE, PAID]);
});

test('reliable: true goes straight to the paid model', async () => {
  behaviour = {};
  assert.equal((await run({ reliable: true })).text, `from ${PAID}`);
  assert.deepEqual(calls, [PAID]);
});

test('no credits on the paid model -> the free model is still used', async () => {
  behaviour = { [PAID]: 402 };
  assert.equal((await run({ reliable: true })).text, `from ${FREE}`);
});

test('no credits and the free model is busy -> the original busy error is shown', async () => {
  behaviour = { [FREE]: 429, [PAID]: 402 };
  await assert.rejects(run(), (err) => err.status === 429);
});

test('a bad API key is not retried on the paid model', async () => {
  behaviour = { [FREE]: 401 };
  await assert.rejects(run(), (err) => err.status === 401);
  assert.deepEqual(calls, [FREE]);
});
