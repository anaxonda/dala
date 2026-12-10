# Changelog

## v2.4.12

### Reddit

- Download Reddit threads while Reddit blocks logged-out server requests. The extension reads the thread with your logged-in browser session in the background, so no Reddit tab needs to be open. Stay logged in to Reddit in that browser.
- Fall back to an open thread tab on old, new, or www Reddit, and read old and new Reddit page captures, including video posts.

### Browser extensions

- Firefox: right-click a tab in the tab strip to queue or download it.
- Queue the real headline instead of link text such as "33 comments" when adding Hacker News or Reddit discussion links from a listing.
- Rename **Open challenged pages in browser** to **Open blocked pages in browser**. Pages that return HTTP 401/403, forum pages, and YouTube transcripts can now wait for a capture from your browser.
- Show a banner while translation is on, and add **Export without translation** when a translated bundle fails.

### Translation

- Add the `llm-google` provider (**LLM with Google Translate fallback**).
- Wait for LLM provider rate-limit cooldowns up to two minutes, retry temporary provider errors, and stop on Google Translate rate limits instead of retrying every batch.

### Extraction

- Use plain HTTP results first when headless browser fallback is enabled and the page is readable.
- Report unreachable Wayback snapshot hosts separately from other failures.
- Reuse captured pages for Hacker News linked articles and YouTube metadata.

### Release assets

- Align the Python package and both browser extensions at 2.4.12. Release assets include the Chrome ZIP, AMO-signed Firefox XPI, and installer bundle.

## v2.4.10

### LLM settings

- Explain Auto's provider priority. With blank model and key fields, Dala uses the first configured provider in this order. Gemini, OpenRouter, then OpenAI.
- Refresh the model presets and defaults for all three providers. Keep custom model IDs available.
- Save model selections correctly and route direct OpenAI model IDs and key overrides to their provider.

### Browser extensions

- Stop the popup from scrolling into blank space beyond its top and bottom edges in Chromium and Firefox.
- Click a queued item's title or URL to open it in a new tab. Use its checkbox to select it.
- The v2.4.10 GitHub release pairs the v2.4.10 Python package and installer bundle with the v2.4.11 Chrome ZIP and AMO-signed Firefox XPI.

## v2.4.9

### YouTube

- Convert YouTube Shorts and livestream links directly.
- Add optional timestamp links to the first caption in each minute in EPUB and PDF exports. Enable them with `--yt-timestamps` or **Link Transcript Timestamps** under **YouTube Settings**.

### Extraction and browser extensions

- Resolve Reddit share links and preserve thread query parameters when requesting JSON. Reddit may still block unauthenticated JSON requests.
- Follow advertised forum pagination URLs and keep browser captures on their original page numbers.
- Improve driver selection, recover comments from custom-domain WordPress posts and redirected Substack posts, and apply linked-site profiles to Hacker News articles.
- Fix Chrome download preparation on newer Chromium builds and keep saved forum settings from changing YouTube and Hacker News downloads.

### Release assets

- Align the Python package and both browser extensions at 2.4.9. Release assets include the Chrome ZIP, AMO-signed Firefox XPI, and installer bundle.

## v2.4.7

### PDF sources
- Convert direct PDF URLs and PDFs linked from Hacker News, including redirects and extensionless download URLs.
- Reflow paragraphs and headings, embed photographs, vector figures and tables, and retain captions and image settings.
- Move page-bottom footnotes out of running prose; preserve resolvable references and return links across numeric, Roman, alphabetic, symbolic, column-local and endnote structures.
- Preserve annotated citations, internal cross-references and external links, including links associated with rasterized figures.
- Fall back to plain text when layout extraction fails; scans remain image-based without OCR.

### Browser extensions
- Show saved page titles in compact queue rows, with individual selection, select-all and bulk deletion. Retain titles when editing URLs and keep concurrent queue additions.
- Restore right-click queue and download actions on background/browser startup, supporting page, link, selection, image, media and editable contexts across Firefox and Chromium menu APIs.
- Remove development-only debug capture controls and scripts from the public extensions. Local server diagnostic endpoints remain available for development.

### Extraction and packaging
- Improve Financial Times web/app capture cleanup and preserve photographs inside image controls, responsive picture elements and inline placeholders.
- Keep PDF anchors and caption links during ebook cleanup; use URL-safe image filenames and surface EPUB writing errors.
- Add `pdfplumber` and its PDFium renderer to the base dependencies for PDF input. PDF output still requires optional browser support.
- Keep the Python package at 2.4.7; replace this release’s browser assets with extension version 2.4.8 to remove debug controls. Rebuild Chrome, AMO-signed Firefox and installer assets.

## v2.4.6

### Bundle reliability
- Continue processing when individual sources fail or stall, with bounded source and browser recovery deadlines.
- Reuse already-open challenge tabs and accept successful captures during the recovery window.
- Checkpoint completed articles for retries after server restarts; expose progress, finish-available, and retry-skipped controls without additional toasts.

### Figures and offline media
- Preserve inline figures, captions, and figure anchors using explicit page relationships across publishers.
- Reuse captured responsive and lazy-loaded image variants before network recovery, retaining distinct image identities.
- Mark unavailable images only after recovery fails and report media warnings in the existing status area.

### Release assets
- Align Python and both browser extensions at 2.4.6; rebuild Chrome, AMO-signed Firefox, and installer assets.

## v2.4.2

### Android / Termux install
- Added a Termux-specific path to the shell installer that avoids `uv tool install`/`uv pip`, uses Termux Python with `pip --user`, preinstalls native `python-lxml` and `python-pillow`, and applies constraints for the compatible server stack.
- Re-running the Termux installer now skips package and pip work when Dala is already installed; use `--upgrade` for updates.
- Updated Termux:Widget start/stop/status scripts to manage the installed `dala-server` command instead of an old source checkout, and included the Android helpers in the installer release bundle.

### Site profile config
- Packaged site profiles now load from JSON so the base install does not require PyYAML.
- Custom `sites.yaml` remains supported when `dala[config]` is installed; custom `sites.json` is supported without extra dependencies.

## v2.3.6
- **Package:** Include missing Firefox extension XPI (v2.3.5) in the release.

## v2.3.5

### Keyboard Shortcuts & Feedback
- Fixed "Queue shortcut failed" error toast in Firefox by properly handling message responses.
- Fixed missing toast notifications for keyboard shortcuts in Chrome by implementing robust response handling.
- Added immediate visual feedback ("Starting EPUB download...", "Added to EPUB queue") for native keyboard shortcuts (Ctrl+Shift+E / Ctrl+Shift+Q) in both browsers, ensuring feedback even if the browser consumes the key event.

### YouTube Improvements
- **Periodic Thumbnails:** Added an option to embed 3 periodic thumbnails (at ~25%, 50%, 75% timestamps) into YouTube transcripts for visual context. Toggleable via the extension popup ("Video Thumbnails").
- **Language & Caption Control:** New settings in the Extension Options page (and CLI flags `--yt-lang`, `--yt-auto`) allow you to specify preferred transcript languages (e.g., `en,es`) and whether to prioritize Manual or Auto-generated captions. The driver will now attempt to find the best match or auto-translate if necessary.

### Extension Reliability & Pipeline Alignment
- **Unified Data Context:** Refactored `background.js` to ensure keyboard shortcuts and context menu actions invoke the same data-gathering logic as the popup UI. Specifically, they now check the `include_cookies` option and fetch `browser.cookies.getAll()` for the target URL, transmitting the session state to the backend. This enables authenticated scraping (e.g., paywalls) via shortcuts which previously failed due to missing cookies.
- **Mitigating Background Throttling:** Bundle downloads previously hung on background tabs due to browser resource throttling of `executeScript` callbacks. Implemented a `Promise.race` wrapper around script injection with a 5-second timeout. If a background tab is unresponsive, the extension now fails soft, logging a timeout and proceeding to the next URL (falling back to server-side scraping) instead of stalling the entire queue.
- **Zombie/Discarded Tab Handling:** Added explicit checks for `tab.discarded` in `popup.js`. The extension now skips client-side DOM injection for suspended/unloaded tabs immediately, avoiding API errors and deadlocks, and relying on the backend to fetch the content freshly.

### Download Reliability
- **Browser Download Retry:** If the browser fails to save the file with the specific filename (e.g. due to invalid characters), the extension now automatically retries with a safe, generic filename (`web_to_epub_export.epub`).
- **Error Notifications:** If download fails completely, a desktop notification now shows the exact error message from the browser API.
- **Server-Side Backup:** The server now logs the full path of the generated EPUB in `/tmp` (e.g., `✅ Generated EPUB at: /tmp/tmpAbCdEf.epub`). If the browser download fails, the file can still be recovered from the server's temporary directory.

### Recursive Comment Fetching
- **HN + Source Comments:** When a Hacker News post links to a supported site (e.g. Substack), the downloader now fetches *both* the HN comments AND the original article's native comments.
- **Unified TOC:** The Table of Contents is structured with the Article at the top, and both comment threads (dynamically labeled, e.g., "Substack Comments" and "HN Comments") nested as children for easy navigation.

### Washington Post images
- Extract origin URLs from `imrs.php` proxies and try those first, so WaPo images download reliably.
- If no images survive extraction, parse `__NEXT_DATA__` and inject the listed images into the article body.
- Safer image wrapping tolerates detached tags; `LOGLEVEL=DEBUG` now shows per-image candidates/fetches when needed.
- Added missing `parse_srcset_with_width`, configurable logging, and origin/`__NEXT_DATA__` handling to unblock image downloads and document the WaPo improvements.

### UI & queue polish
- Popup queue is now an editable textarea: paste/edit URLs directly; changes auto-save and the queue persists across downloads.
- Added context-menu action “Download Page to EPUB” for immediate conversion of the current page/link; queue remains untouched.

### Metadata consistency
- Unified article meta block across drivers (Article Source/Author/Date/Site; archive notice where applicable). HN/Reddit external articles now show consistent metadata alongside thread context.

### Image cleanup
- Generic image processing strips placeholders (grey-placeholder), flattens wrappers, dedupes captions, and enforces `<div class="img-block"><img class="epub-image">` with a single caption when present.
- Figures/spans are unwrapped; duplicate captions removed.

### Reddit media fixes
- Image-link posts (`i.redd.it/...png`) render as the article with embedded images.
- Comment image links are inlined and fetched (skipping non-file wiki pages).

### Wikimedia fetch tuning
- Wikimedia images fetched with Commons referer + project UA; targeted fallbacks added and logging when blocked (ongoing).

### Forum image HTML simplification
- **Problem:** XenForo lightbox markup (`lazyloadPreSize`, `lbContainer*`, zoomer stubs, `data-lb-*`, `data-zoom-target`, empty `title`) leaked into the EPUB, leaving nested wrappers and non-reader-safe attributes.
- **Fix:** Added forum-specific cleanup in `ForumImageProcessor` to strip lightbox attrs, unwrap XenForo containers, and remove zoomer divs while still running the same asset mapping/dedup logic.
- **Result:** EPUB now emits minimal image HTML (`<div class="img-block"><img class="epub-image" src="..."></div>` plus caption when found) without breaking filename mapping or preload reuse.

### Forum attachment reliability
- **What was broken:** Page fragments (`#replies`) kept every fetch on page 1; popup closed before fetch finished; discovery crashed on lightbox nodes without `closest`; “enough assets” skipped re-fetch when only avatars/1x1s were present; 409/redirect fetches aborted; attachments on page 2/3 never entered the preload map, causing misses/dupes.
- **Fixes applied:** Strip fragments before building `page-N` URLs so pages 2/3 load; move all asset fetching to background after the popup closes; always re-fetch/merge assets and dedupe by URL instead of early-skipping; filter strictly to `/attachments/`, skip avatars/1x1/data GIFs; expand lightbox selectors (`[data-lb-*]`, `.bbImage`, `a.attachment`, `[data-attachment-id]`) with guards for missing `closest`; binary fetch uses `cache: reload` and retries query-stripped URLs on 409/opaque redirects. Result: all post attachments across pages are discovered and reused without duplication.

### Reddit Driver
- Reddit/old.reddit/redd.it links now fetch via the JSON API (`raw_json=1`), render self-posts or linked articles, and include threaded comments with navigation. Works in both CLI and the Firefox extension via the existing FastAPI backend.

### Forum Driver & Attachments
- Forum threads (e.g., XenForo) now support page ranges, asset preloading from the browser, and external images. The Firefox extension can fetch gated attachments with your session cookies and embed them into EPUBs.
