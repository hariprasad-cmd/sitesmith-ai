// Tests the OpenRouter streaming client against a fake local server that
// speaks the same SSE format, so no API key or internet is needed.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let server;
let scenario = 'ok';
let lastBody = null;

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      lastBody = JSON.parse(body);
      if (scenario === 'rate-limit') {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Rate limit exceeded', code: 429 } }));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
      res.write(': OPENROUTER PROCESSING\n\n'); // keep-alive comment, must be ignored
      send({ choices: [{ delta: { reasoning: 'Let me think...' } }] });
      if (scenario === 'mid-error') {
        send({ error: { message: 'Provider returned error', code: 502 } });
        return res.end();
      }
      // Split one JSON line across two network chunks to test buffering.
      const line = `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello ' } }] })}\n\n`;
      res.write(line.slice(0, 20));
      await new Promise((r) => setTimeout(r, 20));
      res.write(line.slice(20));
      send({ choices: [{ delta: { content: 'world' }, finish_reason: scenario === 'length' ? 'length' : 'stop' }] });
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.NODE_ENV = 'test';
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.AI_MODE = 'openrouter';
  process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const load = () => import('../src/ai/openrouter.js');

test('streams content and reasoning, ignores keep-alives, handles split chunks', async () => {
  scenario = 'ok';
  const { streamChat } = await load();
  const parts = [];
  for await (const p of streamChat({ messages: [{ role: 'user', content: 'hi' }] })) parts.push(p);

  assert.deepEqual(parts, [
    { type: 'reasoning', text: 'Let me think...' },
    { type: 'content', text: 'Hello ' },
    { type: 'content', text: 'world' },
    { type: 'finish', reason: 'stop' },
  ]);
  assert.equal(lastBody.stream, true);
  assert.equal(lastBody.model, 'openrouter/free');
});

test('429 becomes a friendly rate-limit message', async () => {
  scenario = 'rate-limit';
  const { streamChat } = await load();
  await assert.rejects(
    async () => {
      for await (const _ of streamChat({ messages: [] })) {
        /* drain */
      }
    },
    (err) => err.status === 429 && /busy right now/.test(err.message),
  );
});

test('error sent in the middle of a stream is raised', async () => {
  scenario = 'mid-error';
  const { streamChat } = await load();
  await assert.rejects(async () => {
    for await (const _ of streamChat({ messages: [] })) {
      /* drain */
    }
  }, /Provider returned error/);
});

test('ai.writeFile rejects output that was cut off', async () => {
  scenario = 'length';
  const ai = await import('../src/ai/index.js');
  const file = { path: '/App.js', description: 'app' };
  await assert.rejects(ai.writeFile({ prompt: 'x', file, plan: [file], relatedFiles: {} }, () => {}), /cut off/);
});
