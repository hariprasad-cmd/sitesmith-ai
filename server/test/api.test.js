// End-to-end API tests against a real (local) MongoDB test database, using the
// mock AI so no API key or network is needed. Run: npm test
process.env.NODE_ENV = 'test';
process.env.AI_MODE = 'mock';
process.env.MOCK_DELAY_MS = '0';

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';

const { startTestMongo } = await import('./helpers/mongo.js');
const { createApp } = await import('../src/app.js');
const { connectDB, disconnectDB } = await import('../src/db.js');

const app = createApp();

/** Reads a whole SSE response and returns [{ event, data }]. */
function sse(req) {
  return req
    .buffer(true)
    .parse((res, cb) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => cb(null, body));
    })
    .then((res) => {
      const events = res.body
        .split('\n\n')
        .map((block) => {
          const event = block.match(/^event: (.+)$/m)?.[1];
          const data = block.match(/^data: (.+)$/m)?.[1];
          return event ? { event, data: JSON.parse(data) } : null;
        })
        .filter(Boolean);
      return { res, events };
    });
}

async function signup(name = 'Asha', email = `user${Date.now()}${Math.random()}@test.dev`) {
  const agent = request.agent(app); // keeps the auth cookie between requests
  const res = await agent.post('/api/auth/register').send({ name, email, password: 'password123' });
  assert.equal(res.status, 201);
  return agent;
}

let mongo;
before(async () => {
  mongo = await startTestMongo();
  await connectDB(mongo.uri);
  await mongoose.connection.db.dropDatabase();
});
after(async () => {
  await mongoose.connection.db?.dropDatabase();
  await disconnectDB();
  await mongo?.stop();
});

describe('auth', () => {
  test('register, me, logout, login', async () => {
    const agent = request.agent(app);
    const email = 'meera@test.dev';

    const reg = await agent.post('/api/auth/register').send({ name: 'Meera', email, password: 'password123' });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.user.password, undefined, 'hash must never be returned');
    assert.match(reg.headers['set-cookie'][0], /HttpOnly/);

    assert.equal((await agent.get('/api/auth/me')).body.user.email, email);
    await agent.post('/api/auth/logout');
    assert.equal((await agent.get('/api/auth/me')).status, 401);

    const bad = await agent.post('/api/auth/login').send({ email, password: 'wrong-password' });
    assert.equal(bad.status, 401);
    const good = await agent.post('/api/auth/login').send({ email: 'MEERA@test.dev', password: 'password123' });
    assert.equal(good.status, 200);
  });

  test('rejects duplicate email and weak input', async () => {
    const dup = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Meera', email: 'meera@test.dev', password: 'password123' });
    assert.equal(dup.status, 409);

    const weak = await request(app).post('/api/auth/register').send({ name: 'M', email: 'nope', password: '1' });
    assert.equal(weak.status, 400);
    assert.ok(weak.body.details.length >= 2);
  });

  test('project routes require login', async () => {
    assert.equal((await request(app).get('/api/projects')).status, 401);
  });
});

describe('projects', () => {
  test('full flow: create, generate, chat, edit, restore, publish', async () => {
    const agent = await signup();

    const created = await agent.post('/api/projects').send({ prompt: 'A landing page for a yoga studio in Pune' });
    assert.equal(created.status, 201);
    const id = created.body.project._id;
    assert.equal(created.body.project.name, 'Yoga Studio In Pune');
    assert.equal(created.body.project.status, 'pending');

    // Generation streams steps, the plan, per-file progress, then done.
    const gen = await sse(agent.post(`/api/projects/${id}/generate`));
    assert.equal(gen.res.headers['content-type'], 'text/event-stream; charset=utf-8');
    const names = gen.events.map((e) => e.event);
    assert.equal(names[0], 'steps');
    assert.equal(names.at(-1), 'done');
    const plan = gen.events.find((e) => e.event === 'plan').data;
    assert.equal(plan.files[0].path, '/App.js');
    const doneFiles = gen.events.filter((e) => e.event === 'file' && e.data.status === 'done').map((e) => e.data.path);
    assert.deepEqual(doneFiles.sort(), plan.files.map((f) => f.path).sort());
    const doneSteps = gen.events.filter((e) => e.event === 'step' && e.data.status === 'done').map((e) => e.data.id);
    assert.deepEqual(doneSteps, ['plan', 'files', 'check', 'save']);

    let project = (await agent.get(`/api/projects/${id}`)).body.project;
    assert.equal(project.status, 'ready');
    assert.equal(project.version, 1);
    assert.equal(project.security.status, 'secure', JSON.stringify(project.security.findings));
    assert.ok(project.files['/App.js'].includes("import Hero from './components/Hero'"));
    assert.ok(project.files['/components/Hero.js'].includes('export default function Hero'));
    assert.deepEqual(project.messages.map((m) => m.kind), ['text', 'plan', 'text']);

    // Can't generate twice.
    assert.equal((await agent.post(`/api/projects/${id}/generate`)).status, 409);

    // Agent chat edit: changes styles.css and adds a new component file.
    const chat = await sse(agent.post(`/api/projects/${id}/chat`).send({ message: 'Make the accent colour teal' }));
    assert.equal(chat.events.at(-1).event, 'done');
    project = (await agent.get(`/api/projects/${id}`)).body.project;
    assert.match(project.files['/styles.css'], /--accent: #0d9488;/);
    assert.ok(project.files['/components/Announcement.js']);
    assert.match(project.files['/App.js'], /<Announcement \/>/);
    assert.match(project.messages.at(-1).content, /teal/);

    // Manual edit of one file.
    const files = { ...project.files, '/components/Hero.js': project.files['/components/Hero.js'].replace('Get started', 'Book a class') };
    const put = await agent.put(`/api/projects/${id}/files`).send({ files });
    assert.equal(put.status, 200);
    assert.deepEqual(put.body.warnings, []);
    assert.match(put.body.project.files['/components/Hero.js'], /Book a class/);
    assert.equal(put.body.project.version, 3, 'generate=1, chat=2, manual save=3');

    // Bad manual saves are rejected.
    assert.equal((await agent.put(`/api/projects/${id}/files`).send({ files: { '/Hero.js': 'x' } })).status, 400);
    assert.equal((await agent.put(`/api/projects/${id}/files`).send({ files: { ...files, '/index.js': 'x' } })).status, 400);

    // Versions: newest first -> manual, chat, first.
    const { versions } = (await agent.get(`/api/projects/${id}/versions`)).body;
    assert.deepEqual(versions.map((v) => v.source), ['manual', 'ai', 'ai']);
    assert.equal(versions[0].files, undefined, 'list should not include files');

    // Restore the first version.
    const restored = await agent.post(`/api/projects/${id}/versions/${versions[2]._id}/restore`);
    assert.equal(restored.status, 200);
    assert.match(restored.body.project.files['/styles.css'], /--accent: #4f46e5;/);
    assert.equal(restored.body.project.files['/components/Announcement.js'], undefined);

    // Publishing: not visible before; after, a bundled, sandboxed HTML page.
    assert.equal((await request(app).get(`/site/${id}`)).status, 404);
    assert.equal((await agent.post(`/api/projects/${id}/publish`).send({ published: true })).status, 200);
    const site = await request(app).get(`/site/${id}`);
    assert.equal(site.status, 200);
    assert.match(site.headers['content-security-policy'], /^sandbox allow-scripts/);
    assert.match(site.headers['content-security-policy'], /script-src 'sha256-/);
    assert.match(site.headers['permissions-policy'], /camera=\(\)/);
    assert.equal(site.headers['x-content-type-options'], 'nosniff');
    assert.match(site.text, /<script type="importmap">/);
    assert.match(site.text, /esm\.sh\/react@18\.3\.1/);
    assert.match(site.text, /cdn\.tailwindcss\.com/);
    assert.ok(site.text.includes('Yoga Studio In Pune'));
    assert.ok(site.text.includes('--accent'), 'styles.css is inlined');

    const community = await request(app).get('/api/community');
    assert.ok(community.body.projects.some((p) => p._id === id));

    await agent.post(`/api/projects/${id}/publish`).send({ published: false });
    assert.equal((await request(app).get(`/site/${id}`)).status, 404);
  });

  test('security: leaked secrets block publishing and take a live site offline', async () => {
    const agent = await signup();
    const { project } = (await agent.post('/api/projects').send({ prompt: 'A site for a book club in Mysuru' })).body;
    await sse(agent.post(`/api/projects/${project._id}/generate`));
    const { files } = (await agent.get(`/api/projects/${project._id}`)).body.project;

    // Publish while clean -> live.
    assert.equal((await agent.post(`/api/projects/${project._id}/publish`).send({ published: true })).status, 200);
    assert.equal((await request(app).get(`/site/${project._id}`)).status, 200);

    // Someone pastes an API key into the code and saves.
    const leaked = { ...files, '/App.js': `const KEY = '${['sk', 'or', 'v1', 'a1'.repeat(16)].join('-')}';\n${files['/App.js']}` };
    const put = await agent.put(`/api/projects/${project._id}/files`).send({ files: leaked });
    assert.equal(put.body.project.security.status, 'blocked');
    assert.equal(put.body.project.security.findings[0].rule, 'secret');

    // The live site stops being served, and publishing again is refused with the reasons.
    assert.equal((await request(app).get(`/site/${project._id}`)).status, 403);
    const again = await agent.post(`/api/projects/${project._id}/publish`).send({ published: true });
    assert.equal(again.status, 422);
    assert.match(again.body.message, /security issue/);
    assert.equal(again.body.details[0].rule, 'secret');
  });

  test("security: chat replies report what the scanner sees, not just the AI's claim", async () => {
    const agent = await signup();
    const { project } = (await agent.post('/api/projects').send({ prompt: 'A site for a pottery studio in Auroville' })).body;
    await sse(agent.post(`/api/projects/${project._id}/generate`));
    const { files } = (await agent.get(`/api/projects/${project._id}`)).body.project;
    const leaked = { ...files, '/App.js': `const KEY = '${['sk', 'or', 'v1', 'c3'.repeat(16)].join('-')}';\n${files['/App.js']}` };
    await agent.put(`/api/projects/${project._id}/files`).send({ files: leaked });

    // The mock AI can't remove the key, so the issue must be reported as still there.
    const chat = await sse(agent.post(`/api/projects/${project._id}/chat`).send({ message: 'Fix these security issues: /App.js line 1 leaked key' }));
    assert.equal(chat.events.at(-1).event, 'done');
    const last = chat.events.at(-1).data.project.messages.at(-1).content;
    assert.match(last, /Security check: 1 blocking issue still remains: \/App\.js line 1 \(secret\)/);
  });

  test('publishing a project with a code error is refused with the reason', async () => {
    const agent = await signup();
    const { project } = (await agent.post('/api/projects').send({ prompt: 'A site for a chess club' })).body;
    await sse(agent.post(`/api/projects/${project._id}/generate`));
    const { files } = (await agent.get(`/api/projects/${project._id}`)).body.project;
    await agent.put(`/api/projects/${project._id}/files`).send({ files: { ...files, '/components/Hero.js': 'export default function Hero( {' } });
    const res = await agent.post(`/api/projects/${project._id}/publish`).send({ published: true });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /code error/);
  });

  test("users can't see or change each other's projects", async () => {
    const owner = await signup('Owner');
    const intruder = await signup('Intruder');
    const { project } = (await owner.post('/api/projects').send({ prompt: 'A bakery website with online menu' })).body;

    assert.equal((await intruder.get(`/api/projects/${project._id}`)).status, 404);
    assert.equal((await intruder.delete(`/api/projects/${project._id}`)).status, 404);
    assert.equal((await intruder.post(`/api/projects/${project._id}/generate`)).status, 404);
    assert.equal((await intruder.get('/api/projects')).body.projects.length, 0);
    assert.equal((await intruder.get('/api/projects/not-an-id')).status, 404);
  });

  test('only one AI job per project at a time', async () => {
    const agent = await signup();
    const { project } = (await agent.post('/api/projects').send({ prompt: 'A portfolio for a UX designer' })).body;
    const { Project } = await import('../src/models/Project.js');
    await Project.updateOne({ _id: project._id }, { status: 'generating', generatingSince: new Date() });
    const res = await agent.post(`/api/projects/${project._id}/generate`);
    assert.equal(res.status, 409);
  });

  test('demo limits: projects per account and the shared daily AI quota', async () => {
    const { config } = await import('../src/config.js');
    const agent = await signup();
    config.maxProjectsPerUser = 1;
    assert.equal((await agent.post('/api/projects').send({ prompt: 'A site for a chess club in Pune' })).status, 201);
    const second = await agent.post('/api/projects').send({ prompt: 'A site for a tennis club in Pune' });
    assert.equal(second.status, 403);
    assert.match(second.body.message, /1 projects per account/);
    config.maxProjectsPerUser = 0;

    config.dailyAiLimit = 1; // earlier tests already started AI jobs today
    const blocked = await agent.post('/api/projects').send({ prompt: 'A site for a yoga club in Pune' });
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.message, /free AI limit for today/);
    config.dailyAiLimit = 0;
  });

  test('AI quota: deleting a project does not give quota back, and limits are per user too', async () => {
    const { config } = await import('../src/config.js');
    const { AiJob } = await import('../src/models/AiJob.js');
    const agent = await signup();
    const { project } = (await agent.post('/api/projects').send({ prompt: 'A site for a pottery studio' })).body;
    await sse(agent.post(`/api/projects/${project._id}/generate`));
    assert.equal(await AiJob.countDocuments({ project: project._id }), 1);

    // Deleting the project keeps its AI job on the books.
    assert.equal((await agent.delete(`/api/projects/${project._id}`)).status, 204);
    assert.equal(await AiJob.countDocuments({ project: project._id }), 1);

    // One account can't use more than its own daily share.
    config.userDailyAiLimit = 1;
    const next = (await agent.post('/api/projects').send({ prompt: 'A site for a candle shop' }));
    assert.equal(next.status, 429);
    assert.match(next.body.message, /your AI builds for today/);
    // ...but another account still can.
    const other = await signup();
    assert.equal((await other.post('/api/projects').send({ prompt: 'A site for a candle shop' })).status, 201);
    config.userDailyAiLimit = 0;
  });

  test('AI quota: a job that would go over the limit is refused and not counted', async () => {
    const { config } = await import('../src/config.js');
    const { AiJob } = await import('../src/models/AiJob.js');
    const agent = await signup();
    const { project } = (await agent.post('/api/projects').send({ prompt: 'A site for a bakery in Goa' })).body;
    const before = await AiJob.countDocuments();
    config.dailyAiLimit = before; // quota is exactly used up
    const res = await agent.post(`/api/projects/${project._id}/generate`);
    assert.equal(res.status, 429);
    assert.equal(await AiJob.countDocuments(), before);
    config.dailyAiLimit = 0;
  });

  test('validation and delete', async () => {
    const agent = await signup();
    assert.equal((await agent.post('/api/projects').send({ prompt: 'short' })).status, 400);
    const { project } = (await agent.post('/api/projects').send({ prompt: 'A site for a cycling club' })).body;
    assert.equal((await agent.post(`/api/projects/${project._id}/chat`).send({ message: 'hi there' })).status, 409);
    assert.equal((await agent.delete(`/api/projects/${project._id}`)).status, 204);
    assert.equal((await agent.get(`/api/projects/${project._id}`)).status, 404);
  });
});
