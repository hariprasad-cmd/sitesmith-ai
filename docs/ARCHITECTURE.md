# SiteSmith AI: architecture

## Overview

```
 Browser (React + Vite)                         Server (Express 5)                       MongoDB
 ──────────────────────                         ──────────────────                       ───────
 Home: prompt         ── POST /api/projects ──▶ create Project (status=pending) ──────▶ projects
 Builder opens        ── POST /:id/generate ──▶ services/generation.js
                      ◀── Server-Sent Events ──   1. plan    AI returns a JSON file list
   progress dashboard     steps/plan/file/done    2. files   up to 3 files written at once ──▶ OpenRouter
                                                  3. check   auto-fix, syntax-parse, imports
                                                  4. save    files + version ───────────────▶ projects, versions
 Chat: "make it blue" ─ POST /:id/chat ────────▶ AI replies with <edit>/<file>/<delete> operations
 Code editor (Cmd+S)  ── PUT /:id/files ───────▶ save + version
 Publish              ── POST /:id/publish ────▶ security scan + test build, then isPublished=true
 Anyone               ── GET /site/:id ────────▶ esbuild bundle → one HTML page (strict CSP, sandboxed)
```

A generated website is a small React project (`/App.js`, `/styles.css`, `/components/*.js`) stored as
`[{ path, content }]`. The builder runs it in the browser with **Sandpack**; published pages are bundled
on the server with **esbuild**; export produces a ready-to-run **Vite** project (.zip).

## Generation pipeline (`server/src/services/generation.js`)

1. **Plan.** The model returns `{ projectName, files: [{ path, description, exports, imports }] }`.
   `extractJson` tolerates code fences and trailing commas; zod validates; one retry on invalid JSON;
   `tidyPlan` drops unsafe paths and always adds `/App.js` and `/styles.css`.
2. **Write files in parallel** (`lib/pmap.js`, concurrency 3). Every file prompt contains the whole plan,
   so imports/exports line up even though files are written at the same time. Files come back as plain
   code blocks (not code inside JSON, which weaker models often mis-escape).
3. **Check every file.** `validateAndFixCode` repairs common mistakes (`class`→`className`, unclosed
   void tags, missing default export/React import, TypeScript leftovers, wrong import folders) and
   applies safe security fixes. `checkSyntax` parses the result with esbuild; a broken file is
   regenerated with the parse error sent back to the model. Failed files get two retry rounds; then a
   placeholder component. Finally every local import must resolve.
4. **Save** the files, a Version, and a chat message. Progress is streamed over SSE; if the browser
   disconnects the job keeps running, and the builder polls when you come back.

`claimProject()` flips `status` to `generating` with one atomic `findOneAndUpdate`, so a project can
never have two AI jobs at once.

## Chat edits (`runUpdate`, `ai/revisions.js`)

- **Relevant files only:** the model gets the files named in the request plus `App.js` and `styles.css`,
  and just the names of the rest (`selectRelevantFiles`). Site-wide requests get everything.
- **Operations, not rewrites:** `<edit path><search>…</search><replace>…</replace></edit>`,
  `<file path>…</file>`, `<delete path />`. XML-style tags avoid JSON escaping problems.
- **All-or-nothing:** if any operation fails, a file stops parsing, or an import breaks, nothing is saved;
  the model gets one retry with the exact errors.
- **Verify, don't trust:** the result is re-scanned for security issues. Remaining or newly introduced
  blockers trigger a retry, and anything left is reported in the chat.

## Security

**Scan (`server/src/security/scanner.js`)**, run on every save and shown as a badge:

| Severity | Examples |
|---|---|
| High (blocks publishing) | leaked keys/tokens/private keys; `eval`, `new Function`, string timers, `document.write`; injected or untrusted scripts, `javascript:` URLs, URL imports; forms posting to other sites; credential/card fields next to bank or brand names; look-alike package names; crypto-miners |
| Medium (warning) | `dangerouslySetInnerHTML`/`innerHTML`; outside requests/connections; untrusted iframes; secrets in localStorage; plain credential fields; unknown packages; long encoded strings |
| Auto-fixed | `target="_blank"` without `rel="noopener noreferrer"`; `http://` asset URLs |

Publishing is refused while high findings exist, and a published site that later gains one stops being
served until it is fixed.

**Hosting (`services/siteBuilder.js`, `routes/public.js`)**
- Content-Security-Policy with `sandbox` (opaque origin: no cookies, no API access), `default-src 'none'`,
  scripts allowed only by the SHA-256 hash of the page's own inline scripts plus trusted CDNs,
  `connect-src 'none'` and `form-action 'none'` (the page cannot send data anywhere).
- `Permissions-Policy` (no camera/mic/location/payment), `Referrer-Policy: no-referrer`, `nosniff`, rate limiting.

**App**
- Passwords hashed with bcrypt; JWT in an httpOnly, SameSite cookie; zod validation on every input;
  helmet headers; rate limits on auth and AI endpoints; every project query is scoped to its owner
  (other users get 404); file paths validated against an allow-list pattern.
- The builder preview runs on Sandpack's separate origin.

## Working with free models

| Problem | Handling |
|---|---|
| Invalid syntax / junk output | esbuild parse check + regenerate with the error |
| Long "thinking" or stalled streams | idle timer only resets on real output (keep-alive pings ignored); 3-minute limit per file; `reasoning.effort: low` |
| Output cut off | higher token limit, "keep files compact" prompt rule, explicit "write a shorter version" on retry |
| Rate limits / busy models | friendly errors, pause between retry rounds |
| Large edit prompts | relevant-file selection |

## Frontend (`client/src`)

| Area | Files |
|---|---|
| Routing, auth state | `App.jsx`, `context/AuthContext.jsx`, `api/client.js` (`api()` + `streamApi()` for SSE) |
| Home | `pages/Home.jsx` (prompt box with voice input, quick-start chips, project list) |
| Builder | `pages/Builder.jsx`, `components/builder/*`: header, Chat/Files sidebar, progress dashboard, Sandpack workspace (preview + editor), version history, publish dialog, security badge |
| Export | `lib/project.js` (Sandpack setup + JSZip export) |

## Tests

`npm test` runs 37 tests against a throwaway MongoDB and the mock AI (no network): auth, the full
generate → chat → edit → restore → publish flow, ownership isolation, the job lock, security gating and
headers, the scanner rules, the code validator, revision parsing/applying, the site builder and the
OpenRouter streaming client (against a fake local server).
