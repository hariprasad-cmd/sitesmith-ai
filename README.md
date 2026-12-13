# SiteSmith AI: AI Website Builder (MERN)

Describe a website in plain English and watch AI build it as a React site, step by step.
Then keep improving it by chatting with the AI agent or editing the code yourself,
and export it as a ready-to-run Vite project or publish it to a shareable link.

**Stack:** MongoDB · Express 5 · React 19 (Vite, Tailwind 4) · Sandpack · esbuild · Node 22 · OpenRouter (free models)

## Features

- Sign up / log in (bcrypt-hashed passwords, JWT in an httpOnly cookie)
- Prompt → AI **plans the files** (JSON) → **writes several React components in parallel** → imports and
  exports are **checked and auto-fixed** → **saved**, with every file's progress streamed live (Server-Sent Events)
- Agent chat: "make the hero darker", "add a pricing section"; the AI edits only the files that need
  to change (search/replace edits or new files), all-or-nothing, with one automatic retry
- Sandpack (CodeSandbox's in-browser bundler) for the live preview and the code editor + file explorer,
  Cmd/Ctrl+S to save
- Version history: every AI edit, manual save and restore is a version you can roll back to
- Preview errors are caught and can be sent back to the AI with one click ("Fix with AI")
- Desktop / tablet / mobile preview sizes
- Export as a ready-to-run Vite project (`.zip`), or publish to `/site/<id>` (bundled on the server with esbuild) and show it in the Community gallery
- Automatic security checks: every site is scanned for leaked keys, code injection, phishing forms, data exfiltration and risky packages; red issues block publishing, and published pages get a strict hash-based Content-Security-Policy
- Mock AI mode, so the whole app runs and demos without an API key

## Run it locally

You need Node 20+ and MongoDB (`brew install mongodb-community`).

```bash
npm run install:all          # installs root, server and client packages
cp server/.env.example server/.env
```

Edit `server/.env`:
- `JWT_SECRET`: any long random string
- `OPENROUTER_API_KEY`: free key from https://openrouter.ai/keys (leave empty to use the mock AI)

```bash
npm run dev
```

This starts three things together:

| Name | What | Where |
|---|---|---|
| `db` | a private MongoDB for this project (data in `.data/`) | port 27018 |
| `api` | Express backend | http://localhost:5100 |
| `web` | React app (Vite) | http://localhost:5175 ← open this |

Want to use your own MongoDB (or Atlas) instead? Set `MONGODB_URI` in `server/.env` and run
`npm run server` and `npm run client` in two terminals.

## Tests

```bash
npm test
```

37 tests: auth, the full create → generate → chat → edit → restore → publish flow, users
not being able to touch each other's projects, the one-AI-job-per-project lock, the code
auto-fixer, search/replace edits, the esbuild site builder, and the OpenRouter streaming parser
(against a fake local server). The
API tests start their own throwaway `mongod`, so they never touch your data.

## Production

```bash
npm run build    # builds the React app into client/dist
npm start        # one Express server serves the API + the built app
```

Set `NODE_ENV=production`, `JWT_SECRET`, `MONGODB_URI`, `OPENROUTER_API_KEY` and
`CLIENT_ORIGIN` on the host.

## Deploy (free)

The repo includes a [`render.yaml`](render.yaml) blueprint for [Render](https://render.com)'s free tier:

1. Create a free MongoDB Atlas cluster. Under **Network Access**, add `0.0.0.0/0`
   (Render's free plan has no fixed IP). Copy the connection string, put the database
   user's password in place of `<db_password>`, and add a database name after
   `.mongodb.net/`, e.g. `.../sitesmith`.
2. On Render: **New → Blueprint**, pick this repo, then paste `MONGODB_URI` and `OPENROUTER_API_KEY` when asked.
3. Render builds the React app and starts one Express server for both the API and the UI.
   `GET /api/health` returns `{"ok":true,"aiMode":"openrouter"}` once the database is connected.

If the deploy fails on start, the log says why: `bad auth` means the password in
`MONGODB_URI` is wrong; `SSL alert number 80` means Atlas is blocking Render's IP.

### Demo limits

| Variable | Default in `render.yaml` | What it does |
| --- | --- | --- |
| `DAILY_AI_LIMIT` | 40 | AI builds and chat edits per 24 hours, across all users |
| `USER_DAILY_AI_LIMIT` | 10 | AI builds and chat edits per 24 hours for one account |
| `MAX_PROJECTS_PER_USER` | 5 | Projects one account can keep |

Every AI job that starts counts, including ones that fail, and deleting a project
doesn't give quota back.

### Reliable AI (optional paid backup)

Free OpenRouter models are often busy or slow. With a few dollars of
[OpenRouter credit](https://openrouter.ai/settings/credits), the app falls back to a
cheap paid model, set in `OPENROUTER_RELIABLE_MODEL`, only when it needs to: when the
free model is busy, stalls or errors, and for the retry after the free model wrote a
broken file or edit.

`render.yaml` sets it to `deepseek/deepseek-v4.1-flash` (about $0.14 in / $0.42 out per
million tokens, so a full site build costs around a cent). Without credit, the paid
model is skipped and the app keeps using free models.

### Keeping the free instance awake

Render's free plan sleeps after 15 minutes without traffic. The
[`keep-awake`](.github/workflows/keep-awake.yml) workflow pings the health check every
10 minutes. Point it at your own deploy with an `APP_URL` repository variable.

## Project layout

```
server/src/
  app.js, index.js, config.js, db.js
  models/        User, Project, Version, AiJob (AI quota ledger)
  routes/        auth.js, projects.js, public.js (published sites + community)
  services/      generation.js  ← the AI pipelines;  siteBuilder.js ← esbuild for published sites
  ai/            openrouter.js (streaming client), prompts.js, codeValidator.js (auto-fixer),
                 revisions.js (chat edits), index.js, mock.js
  lib/           files.js (virtual file system helpers), pmap.js, sse.js, text.js
  middleware/    auth.js (JWT cookie), errors.js
client/src/
  App.jsx (routes), api/client.js (fetch + SSE), context/AuthContext.jsx
  pages/         Home, Auth, Builder, Preview, Community
  components/builder/  Workspace (Sandpack), ProgressDashboard, ChatPanel, StepTracker, FileTree, Menus
  lib/project.js       Sandpack setup + zip export
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works.
