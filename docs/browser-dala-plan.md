# Browser dala: plan and brief

Branch `browser-engine` in this working copy (`~/projects/dala-browser`, a git worktree of `~/projects/epub_downloader`). Push this branch to `origin` (anaxonda/dala) freely. **Never merge into `master`, push `master`, tag, release, or upload to any store**: the owner approves the merge.

Coordination: the owner's Claude Code session ("coordinator") sends you messages in this tmux pane. Write progress, decisions and questions to `docs/coordination.md` (newest at the top, dated). The coordinator reads it; keep it current after each milestone. Questions that block you: write them there and also say them in the pane, then continue with other work.

## Goal
Download web pages as EPUBs **without the local Python server**:
- **The extension** (desktop Chrome/Edge/Brave/Firefox, Firefox for Android) runs the engine itself: any site, with the user's cookies. No server needed.
- **A bookmarklet** for everything else (iPhone/iPad Safari, Chrome for Android, any browser without the extension) hands the page to a **static website** (GitHub Pages, `anaxonda.github.io/dala`) that runs the same engine.
- The Python server and CLI keep working throughout. They're retired only later, once the TypeScript engine passes the recorded test set. A Node CLI comes after the extension works (not part of this run). Mobile app and Cloudflare relay: on hold.

## Decisions already made
- Engine language: **TypeScript**. Python stays the reference until the TS engine matches it.
- The extension's full UI lives **inside the extension** as its own page (queue, settings, saved books, reader). The website serves bookmarklet users, iPhone, and reading.
- **One bookmarklet**:
  - extension installed (the extension marks each page so the bookmarklet can detect it) → hand the page to the extension;
  - otherwise → open the site in a reused tab named "dala", save the page into the site's local queue (IndexedDB), show "Added ✓ (n in queue)", close itself after ~1 s. On iPhone, collect extra same-site pages (forum pages, Reddit JSON, HN) *before* switching, since background tabs get paused.
  - Keep the bookmarklet tiny and fixed (capture, detect, hand over); all logic lives on the site/extension so users never reinstall it.
- Bookmarklet-only limits: the article tab can fetch same-site resources; images are captured at add time; cross-site images work only where the image server allows CORS (substackcdn, medium, wikimedia, imgur, nyt, guardian, ars, twimg yes; i.redd.it, preview.redd.it, i0.wp.com, squarespace no). Show what was left out ("3 images couldn't be fetched without the extension").
- Pasted link lists: with the extension, fetched automatically. Without it, a checklist the user opens and adds one by one; HN (Algolia API) and Wikipedia (REST) fetched directly since they allow CORS.
- Translation: Google's free gtx endpoint, or an LLM with the user's own key (OpenRouter/OpenAI/local). DeepL out. On the site and extension only the end user enters keys; there is no backend key.
- Storage optional (as in bitextual-epub's My books). Queue/library per device; "Download all / Open" library file to move between devices.
- Bookmarklet install: desktop drag (syncs to phone via iCloud/Chrome sync), guided 30-second phone steps; an Apple Shortcut is a possible later option.
- Self-hosting: static files; the extension accepts hand-over from any site; each site generates its own bookmarklet.
- **Share code with bitextual-epub** (`~/projects/bilingual/bitextual`, TS monorepo; GitHub anaxonda/bitextual-epub, site anaxonda.github.io/bitextual-epub) as much as is reasonable: EPUB writing/reading, the web reader (packages/core/reader*.ts), My books library (packages/web/src/library.ts, store.ts), LLM clients and translation (packages/core/translate.ts), site build with strict CSP (packages/web/tools/build.ts). For now copy or vendor into dala with a note of the source commit, structured so it can become a shared package later. Do not modify the bitextual repo (another agent is working there).
- Longer term vision (don't build now, but don't design against it): a shared "EPUB tools" site combining both: upload an EPUB and its translation, or paste a list of articles.

## Phases (go through all four; report at the end of each)
1. **Prepare the Python side** (server keeps working, all existing tests pass):
   - Record a test set from the current Python: saved pages (HTML snapshots, API JSON) for each driver (HN, Reddit, Substack, YouTube, WordPress, forum, generic articles) and the EPUB contents dala produces from them. Use these as golden fixtures for the TS port.
   - One fetch interface replacing the ~25 direct fetches (`fetch_with_retry`, `session.get`, `requests.get`), with server back end now; extension and bookmarklet back ends come in TS.
   - Pure core: HTML/JSON in, EPUB bytes out, no file paths inside. Split dependencies into core and server extras. Each driver declares what it needs (cross-site fetch, cookies, headless browser).
2. **TypeScript engine** (new `web/` or `packages/` area in this repo): API drivers first (HN, Reddit, Substack, YouTube transcripts), then an extraction comparison of trafilatura vs Readability + dala's cleanup on 50–100 real pages (report the numbers), then general articles and images, then EPUB writing (shared with bitextual). Must match the golden fixtures closely; document differences.
3. **The extension running alone**: merge Chrome and Firefox sources into one with a build step per browser; replace the hard-coded `127.0.0.1:8000` with an engine interface (local server if present, else in-extension engine); full UI page; page marker for the bookmarklet. Verify a server-less download end to end in Chromium and Firefox (Playwright can load unpacked extensions in Chromium; use web-ext or Playwright Firefox for Firefox).
4. **Website and bookmarklet**: capture + hand-over, queue in IndexedDB (optional storage), bundle into one EPUB, translation, saved books and reader (shared with bitextual), install page per device; deploy to GitHub Pages from this branch's repo (anaxonda.github.io/dala) only after tests pass. Browser tests in Chromium, Firefox and WebKit at phone and desktop sizes.

## Working rules
- You are the lead (model gpt-6.3-astra, medium). Run your own team of subagents on **gpt-6.2-sol, medium reasoning**; split work sensibly (e.g. golden fixtures, fetch interface, TS drivers, extension, site), keep them off each other's files, and review their work before committing.
- Commit often on `browser-engine` with clear messages; push the branch at milestones.
- Tests: `uv run pytest` must stay green; add TS tests and headless browser tests. Report test results honestly, including failures.
- Paid APIs: you may use the OpenRouter key in `/home/loki/projects/koreader/.env` (OPENROUTER_API_KEY) for translation/summary tests, keep total spend under about $1, and never print, log or commit key values.
- Privacy: never put the owner's name, email or project details in requests to outside services; use a generic User-Agent. Fetching public test pages is fine; be polite (one request at a time per site, cache responses, respect robots for bulk fetching). Wiktionary: very low volume.
- Don't stop processes you didn't start. Port 8766 belongs to something else; use 8790+ for your servers.
- Scratch files: `/tmp/dala-browser-scratch/` (create it).
- Keep the user-facing text plain and clear; update readme.md for new features.

## Disk space (important)
The disk is nearly full: /home has about 15 GB free, and /tmp is a RAM disk with about 2.5 GB free. So:
- Keep scratch small. Delete builds, caches, test outputs and downloaded browsers you no longer need. Don't keep several copies of node_modules or Playwright browsers: reuse the existing Chromium (/usr/bin/chromium) and Playwright Firefox in ~/.cache/ms-playwright. Don't pull new Docker images; `mcr.microsoft.com/playwright:v1.66.1-noble` is already there for WebKit.
- Store recorded fixtures compactly (strip scripts and inline data, gzip large ones), aiming for under ~100 MB in total.
- Check `df -h /home /tmp` before large steps, and stop and ask in docs/coordination.md if under 5 GB would remain.
