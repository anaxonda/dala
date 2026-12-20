## 2026-12-20 · Live translation and baseline

OpenRouter openai/gpt-6-luna translated the full Drainage basin article into Spanish. Total metered cost including pilot was $0.0003589. Google gtx rate-limited the Karst translation with HTTP 429 and displayed a traffic challenge. No substitution or challenge bypass. Details in docs/translation-check.md. Baseline Chromium testing found 44.4% four-word coverage on a split-column article and 21.3% on a Discourse thread. Fixes and reruns underway. Live Reddit returned an access page, so include a public recorded API response separately from 20 live articles.

## 2026-12-20 · Real-world validation plan

Use one shared environment and a compact public-page cache. Compare actual browser and server downloads for 20 URLs, inspect hard media in both browser paths, check device setup and handoff, and run two short translation checks with a combined paid ceiling below $0.10. Start with 13 GB free on /home and 5.8 GB in /tmp. Keep the branch isolated.

## 2026-12-20 · Public deployment verified

https://anaxonda.github.io/dala/ is live from afcd93e. The new Pages environment initially allowed only master. Added browser-engine as an allowed deployment branch and retried the failed deploy job in Actions run 50667493225. All four public files returned HTTP 200 and matched the tested local files byte for byte. The final Python run passed 472 tests, all 22 TypeScript tests passed, and all three ignored packages passed ZIP integrity checks. The branch remains separate from master. No tags, releases or store uploads.

## 2026-12-20 · Phase 4 browser tests

Separate article and app origins passed bookmarklet handoff, two-page bundling with an embedded image, queue order after reload, reader opening and ZIP export and import at 390 and 1280 pixels in Chromium, Firefox and WebKit. WebKit used the existing offline container. Both rebuilt extensions passed again. GitHub Pages was previously disabled. Enabled workflow deployment and will verify the public files. Translation uses mocked tests.

## 2026-12-20 · Phase 3 results

Both temporary extensions produced EPUBs with rendered-only text in Chromium and Firefox. The Firefox shortcut verified automatic fallback with the server unreachable. An earlier run contacted the existing server and created one test EPUB in Downloads. Its fixture contents were verified before removal. Server-specific background code stays separate. Packaging now builds the shared app, toolbar and capture bridge plus both browser bundles. Local XPI is unsigned. No mobile hardware or store upload.

## 2026-12-20 · Phase 2 results

The 13 extraction checks, seven golden comparisons and two mocked translation tests passed. The browser EPUBs retained 425 of 425 normalized tokens, seven links, seven titles and one image. Discussion sections are inline and navigation, language and forum creator differ. See docs/parity.md. Across 80 archived pages, Dala averaged 0.962 F1, Readability 0.960 and Trafilatura 0.946. See docs/comparison.md for sampling and scores.

## 2026-12-20 · Phase 1 verification

The full suite passed all 472 tests with development Playwright installed. Seven compact synthetic captures reproduce normalized EPUBs recorded at b7484e7. The offline conversion API accepts captured HTML, API responses and images. HTTP calls use FetchTransport, with third-party SDK and Playwright internals separate. Install the server extra for FastAPI and Uvicorn. The first replay run failed five cases against a superseded mock interface. Switching replay to FetchTransport resolved them.

## 2026-12-20 · Baseline and driver requirements

437 passed, 4 skipped and 7 failed because Playwright was missing. Adding it to development dependencies. Driver capability checks passed for all seven routes. The comparison uses 80 annotated real pages from the Zyte benchmark. The browser UI and extraction share Capture and Article types. Disk check showed 15 GB available on /home.

## 2026-12-20 · Phase 1 plan

Start with the unchanged pytest suite. Record offline HTML and API inputs for seven driver families and compare normalized EPUB contents before and after refactoring. Move network operations behind an injectable server transport, expose an in-memory conversion boundary, and separate optional server dependencies. Verify CLI and server compatibility and review the diff before pushing browser-engine.

The gpt-6.2-sol team uses medium reasoning. Fixtures owns recordings and replay tests, transport owns network calls, core owns byte output and dependency boundaries. I own driver requirements, integration, tests and branch operations. Next assignments cover TS extraction and comparison, EPUB and reading, extension builds, and site capture. Record each milestone here. Deployment waits for passing tests.
