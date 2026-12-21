# dala: Web pages and threads as books

**dala** turns articles, comment threads, forum posts, Substack pages, and YouTube transcripts into clean EPUBs optimized for e-ink readers such as Kobo/KOReader. It works from a browser extension or CLI, can bundle many links into one anthology, and can preserve logged-in images or attachments when you explicitly share your browser session with the local backend. Translation support built in.

For other browser apps, the [Dala ES module](docs/bundle-api.md) turns captured pages into EPUB bytes in a page or web worker. The [finished EPUB comparisons](docs/parity-files.md) track where the browser edition still differs from the Python engine.

It is built for the "57 tabs I'll read later" problem: make a book out of them.

> Everything mostly usable, i'm sure something doesn't work.

<img src="https://raw.githubusercontent.com/anaxonda/dala/master/firefox_extension/icon.png" alt="dala icon" width="72" />

## Browser edition preview

This branch makes EPUBs on your device. You can also print a book or save it as a PDF in the print dialog. See the [merge assessment](docs/parity-report.md) for measured differences from Python. The older release screenshots and server setup instructions below describe the Python workflow.

### Install the preview extension

Use Node.js 22.18 or later and run these commands in the checkout.

```sh
npm ci --prefix web
./package_extensions.sh
```

Load **web/build/extension-chromium** unpacked in Chrome, Edge or Brave. For a temporary Firefox install, open `about:debugging`, choose **This Firefox**, then load **web/build/extension-firefox/manifest.json**. The local XPI is unsigned. Firefox for Android needs a compatible installation method and has not been tested on a phone.

Use **Current Page** for one tab or **Queue** for a book of selected tabs and pasted links. The popup uses the configured Python server when available. Without it, follow progress in the Dala tab. **Reading queue & books** opens the browser library. Signed-in pages work best when already open. A large page may need a fresh request if its cleaned capture exceeds 1.5 million characters. The popup queue and the reading queue are separate. Keep the server on loopback unless you trust and control the network and server.

Sites you trust under **Sites that may use this extension** can request articles and pictures for pasted links. This includes content visible in matching open tabs and, when cookies are enabled, signed-in pages. The extension checks hostnames with Cloudflare DNS. See the [library API](docs/bundle-api.md) for limits.

Under **Options → Relay**, you can turn off public relay access or [run your own Worker](docs/own-relay.md). **Test** checks the Worker’s daily usage endpoint. **Use the default** restores the shared relay.

### Bookmarklet and library

Open [Dala on GitHub Pages](https://anaxonda.github.io/dala/) or serve **web/build/site/** over HTTPS. Each installation generates its own **Add to Dala** bookmark. On a computer drag it to your bookmarks bar. On a phone use the instructions on the page. Run the bookmark on an article. It hands the page to the extension when installed. Otherwise, it opens a Dala tab and saves the page and accessible images locally. Some sites block bookmarklets, pop-ups, or cross-origin images. A browser extension can usually capture more.

The bookmark shows progress on the article and confirms when the queue accepts it. If the article stays visible, use **Open list** to see the queue. Replace an older bookmark to get immediate feedback even when the publisher blocks external scripts.

On touch devices the bookmarklet collects images, accessible thread pages and Reddit data before switching tabs. If the browser blocks the new tab, tap **Open Dala to add this page**. The receiver shows the queue count and normally closes after a second. With storage disabled, leave the receiver open. The small bookmark loads current capture code from the site each time. Older bookmarks still work with their original capture logic. Switching to the loader once enables automatic updates. Some publishers block external scripts. In that case Dala sends a snapshot with up to 24 same-origin pictures and skips linked pages.

Dala checks lazy and responsive sources, preserves figure captions and can capture visible CSS background images, inline diagrams and gallery slides already in the page. Scroll through dynamic galleries first so the browser loads their content. The queue shows missing images after bookmarklet capture or extension conversion. Each EPUB chapter gives its own count and keeps available alternative text. Images that never appear in the captured page cannot be counted.

Paste links and choose **Download EPUB**. You can use **Add links** first to review the queue. The site can fetch some links directly, including Hacker News and Wikipedia. For **Open to add**, open the link and use **Add to Dala**, or use the extension. If Hacker News works but its linked article is blocked, the book includes comments and explains how to save the article.

Choose EPUB or PDF beside the title. For PDF, choose a page size there too. **Options** includes images, comments, feed dates, forum pages, summaries and translation. Translation sends text to the chosen provider. Site keys stay in the tab. The extension can use keys saved in its settings. Optional translation caching is separate from saving books. **My books** lets you read an EPUB, download the library or open it on another device. Turn off **Save my queue and books in this browser** to keep new items only in the open tab.

### Verify the browser edition

```sh
uv run pytest
cd web
npm run check
npm test
npm run browsers
node bookmarklet-csp.mjs
node job-controls.mjs
cd ..
./package_extensions.sh
uv run python web/extension/test_e2e.py
```

The site tests use Chromium, Playwright Firefox and WebKit at 390 and 1280 pixels. They serve fixtures on loopback ports chosen at startup. On Linux the default Chromium executable is /usr/bin/chromium. The extension tests also need desktop Firefox. Run `npm run build` inside web to rebuild the static files alone. See the [extraction comparison](docs/comparison.md), [real-page EPUB comparison](docs/parity.md), [image tests](docs/images.md) and [live translation checks](docs/translation-check.md).

## Screenshots

| Extension popup | Table of contents |
| --- | --- |
| <img src="https://raw.githubusercontent.com/anaxonda/dala/master/screenshot/Screenshot_20260118_155731.png" width="100%" alt="Dala extension popup with output, image, summary, date range, forum, and translation options" /> | <img src="https://raw.githubusercontent.com/anaxonda/dala/master/screenshot/Screenshot_20260118_155753.png" width="100%" alt="KOReader table of contents for a bundled EPUB" /> |

| Table of contents navigation | Article output |
| --- | --- |
| <img src="https://raw.githubusercontent.com/anaxonda/dala/master/screenshot/Screenshot_20260118_162833.png" width="100%" alt="KOReader table of contents with nested comment entries" /> | <img src="https://raw.githubusercontent.com/anaxonda/dala/master/screenshot/Screenshot_20260118_163015.png" width="100%" alt="Article output with source metadata and readable typography" /> |

<p align="center">
  <img src="https://raw.githubusercontent.com/anaxonda/dala/master/screenshot/Screenshot_20260118_155810.png" width="45%" alt="Threaded comments with e-reader navigation controls" />
  <br />
  <em>Threaded comments with e-reader navigation controls.</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/anaxonda/dala/master/screenshot/translation-underneath.png" width="70%" alt="Underneath translation layout showing translated text below each original paragraph" />
  <br />
  <em>"Underneath" translation layout for bilingual reading.</em>
</p>

## Quick Start

Install the command-line tools and local server. For the CLI alone, use `uv tool install dala`.

```bash
uv tool install "dala[server]"
dala-server
```

For development from a source checkout:

```bash
git clone https://github.com/anaxonda/dala.git
cd dala
uv run dala-server
```

Install the browser extension:

- **Firefox:** install the release XPI when available, or load `firefox_extension/` temporarily from `about:debugging`.
- **Chrome/Brave/Edge:** open `chrome://extensions`, enable **Developer Mode**, click **Load unpacked**, and select `extension_chrome/`.

Then open a page, click the **dala** icon, and click **Download Page**.

Dala opens its local status page when `dala-server` starts. Use `dala-server --no-open` for background services, SSH sessions, or scripts that should not open a browser.

For PDF output, JavaScript-heavy pages without extension capture, or headless browser fallback, see [Headless Browser Support](#headless-browser-support).

### Python API for captured pages

`dala.conversion.convert_captured_epub` takes a captured page and returns EPUB bytes.

```python
from dala.conversion import convert_captured_epub
from dala.models import Source

epub_bytes = await convert_captured_epub(
    Source(url="https://example.com/article", html=captured_html),
)
```

Supply JSON API results and downloaded images as `FetchResponse` values in a
`responses` mapping keyed by their request URLs. Set the response's
`Content-Type` header and provide its final URL and raw body. Missing resources
are handled as unavailable. For custom domains, pass the applicable
`SiteProfile` values in `profiles`.

## What Do I Install?

| Goal | Best path | Extra setup |
| --- | --- | --- |
| Save a normal article | Extension or CLI | None |
| Save the current logged-in page | Extension | None |
| Save forum images or attachments behind login | Extension with **Use Site Cookies** | Usually none |
| Bundle browser links | Extension queue | None |
| Bundle URLs from a file | CLI | None |
| Render JavaScript-heavy pages without extension capture | CLI/headless browser rendering | Headless browser support |
| Generate PDF | Extension or CLI | Headless browser support |
| Download a YouTube transcript | CLI or extension | None |
| AI summaries or LLM translation | CLI or extension | API key |
| Google Translate translation | CLI or extension | No API key |

Headless browser support lets the Dala server control Chrome/Chromium in the background. It is needed for PDF output and some JavaScript-heavy pages, and is separate from the normal Dala browser extension.

## Source Support

| Source | Supported |
| --- | --- |
| Articles and blogs | EPUB/PDF, images, captions, cleanup, date-range discovery, Internet Archive fallback |
| Hacker News | Nested comments with parent/sibling/thread navigation |
| Reddit | Posts, linked article extraction, nested comments, comment images (log in to Reddit in your browser; see [Reddit](#reddit)) |
| Substack | Posts, images, comments, custom domains |
| WordPress | WordPress-specific post and comment extraction |
| Forums | Multi-page threads, logged-in images/attachments, quote-link rewriting |
| YouTube | Transcripts, optional comments, thumbnails, AI cleanup |

## Output and Reading Features

| Feature | Supported |
| --- | --- |
| EPUB | E-reader-oriented typography, metadata, table of contents, image optimization |
| PDF | Document and e-reader presets through headless browser rendering |
| Bundles | Multiple pages combined into one anthology-style file |
| Images | Compact, Balanced, or Full presets; optional grayscale conversion |
| Translation | LLM, Google Translate, or LLM with Google Translate fallback; underneath, side-by-side inspired by [Bitextual](https://github.com/wydengyre/bitextual), EPUB footnote, or replace modes |
| Summaries | Optional LLM-generated summaries for long articles, discussions, forums, and transcripts |

### Reading PDF sources

Give Dala a PDF URL or a Hacker News story linking to one:

```bash
dala "https://example.com/paper.pdf"
dala "https://news.ycombinator.com/item?id=50516245"
```

PDF input works with the base install. Generating PDF output requires optional headless browser support. Dala detects PDFs by response type or file signature, including redirects and download URLs without a `.pdf` suffix. HN comments remain included when enabled.

- Prose reflows into paragraphs and headings with a contents list. Paragraphs split across pages are rejoined, and page-number footers are removed.
- Photographs, vector charts, and tables are embedded in reading order. Captions and table notes remain beside their graphics; tables use images to retain columns and mathematical notation. Images respect the image preset, grayscale, and `--no-images` settings.
- Page-bottom footnotes move to a Footnotes section, with links from the text and return links where references can be resolved. Numeric, Roman, alphabetic, and symbolic labels, column-local notes, and separate endnote sections are supported. Repeated numbering requires destination evidence to disambiguate it.
- PDF annotations retain external links, author-year citations, and internal cross-references. Internal jumps follow PDF destinations and text positions. Links inside rasterized figures appear beside the image; rotated destinations fall back to a page-level jump.

Layout extraction uses `pdfplumber` and PDFium. If it fails, Dala falls back to Poppler (`pdftotext`) when installed, then `pypdf`. Scanned pages can be included as images; OCR is not included. Password-protected or unreadable PDFs retain an explanatory source link. Layout and unannotated footnote detection are heuristic: complex columns, scans, and ambiguous references still need review. Unmatched or ambiguous numbered notes are reported in the conversion log.

## Headless Browser Support

*Basic EPUB downloads do not need headless browser support. This section is about Dala's optional Python support for controlling Chrome/Chromium in the background, not the browser extension.*

Install Dala with headless browser support only if you want PDF output, JavaScript-heavy page rendering without extension capture, or headless browser fallback:

```bash
uv tool install --force "dala[server,browser]"
dala-setup-browser
dala-server
```

For development from a source checkout:

```bash
uv sync --extra browser
uv run dala-setup-browser
uv run dala-server
```

`dala-setup-browser` first tries to use an existing Chromium-compatible browser such as Chrome, Edge, Brave, or Chromium. If none is detected, it installs Playwright's managed Chromium.

<details>
<summary>Installer scripts and launchers</summary>

The `installers/` directory has desktop-oriented installers and wrappers. Windows and macOS installers prompt for optional headless browser support and create a desktop launcher when possible; the Linux wrapper installs or updates from a terminal:

```text
installers/Install or Update Dala.bat       # Windows double-click wrapper
installers/Install or Update Dala.ps1       # Windows PowerShell installer
installers/Install or Update Dala.command   # macOS double-click installer
installers/Install or Update Dala.sh        # Linux terminal installer
```

The `scripts/` directory has conservative lower-level installers that reuse an existing `uv` install, install `uv` only if missing, and make headless browser support opt-in:

```bash
# macOS/Linux
./scripts/install-dala.sh
./scripts/install-dala.sh --headless-browser

# Windows PowerShell
.\scripts\install-dala.ps1
.\scripts\install-dala.ps1 -HeadlessBrowser
```

The `launchers/` directory has double-click templates that start `dala-server` after Dala is installed.

</details>

<details>
<summary>CLI examples for headless browser rendering</summary>

```bash
# Render with an auto-detected browser
uv run dala --browser "https://example.com/article"

# Show the browser window for login/debugging
uv run dala --browser --headed "https://example.com/article"

# Point Dala at a specific browser
uv run dala --browser --browser-executable /usr/bin/google-chrome "https://example.com/article"

# Reuse a dedicated browser profile
uv run dala --browser --browser-profile .browser-profile "https://example.com/article"

# Load an unpacked Chromium-compatible extension
uv run dala --browser --browser-extension /path/to/unpacked-extension "https://example.com/article"
```

</details>

<details>
<summary>Common browser executable paths</summary>

```bash
# macOS
uv run dala --browser --browser-executable "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "https://example.com/article"

# Windows PowerShell
uv run dala --browser --browser-executable "C:\Program Files\Google\Chrome\Application\chrome.exe" "https://example.com/article"

# Linux
uv run dala --browser --browser-executable google-chrome "https://example.com/article"
```

</details>

PDF rendering uses the same browser detection and executable settings. EPUB output may use optimized WebP assets; PDF output feeds Chromium temporary JPEG render assets to avoid oversized embedded RGB image streams.

## Authenticated Pages, Forums, and Difficult Sites

Dala can process pages that are already readable in your browser, including pages that need your login session for images or attachments.

### Forums and gated images

- Log in to the forum in your browser.
- Use the extension with **Use Site Cookies** enabled.
- Enable **Force Forum Driver** if forum auto-detection misses the thread.
- Use **Forum Pages** or **Max Pages** for long threads.

### Reddit

Reddit blocks logged-out automated access, so the Dala server usually cannot read threads by itself. Stay logged in to Reddit in the browser where the extension runs. When the server is blocked, the extension reads the thread data in the background with your browser session and sends it to the server; no Reddit tab needs to be open. If that fails, the extension falls back to an open tab for the thread, on old, new, or www Reddit. CLI-only Reddit downloads may fail while Reddit blocks unauthenticated requests.

### Difficult article pages

The simplest workflow is normal browser capture: open the article until it is readable in your everyday browser, then click the Dala extension. If you use a browser extension to make pages readable, install it in the same browser where you run Dala.

Headless browser fallback is an advanced local fallback for automation and testing. The server uses a dedicated Dala browser profile at `~/.local/share/dala/browser-profile` by default; it does not automatically use your normal browser profile.

<details>
<summary>Advanced: headless browser extensions for local testing</summary>

Headless browser fallback can load an unpacked Chromium-compatible extension when you explicitly provide its path. This is useful for local automation tests where the rendered browser needs the same helper extension behavior you use interactively. Configure it with:

```bash
export DALA_BROWSER_EXTENSION_PATH=/path/to/unpacked-extension
export DALA_BROWSER_EXECUTABLE=/usr/bin/google-chrome
export DALA_BROWSER_PROFILE_DIR=/path/to/custom/dala-chromium-profile
```

Only load extensions you trust, and only when running a local server you control.

</details>

When a site serves an interactive bot challenge, Dala defaults to archive fallback. If **Open blocked pages in browser** is enabled, pages that return HTTP 401/403 or a challenge also wait for a browser capture after the archive fallback fails. For a bundle, the extension checks existing tabs first and opens a new tab only if none matches. Resolve the challenge in that tab; Dala checks every three seconds for a readable capture for up to two minutes. An accepted capture gets a separate conversion deadline. Other sources continue processing, and unresolved or failed sources are skipped. Single-page downloads ask you to run Dala again from the readable tab. The server API can adjust verification time with `browser_recovery_timeout_seconds` (0–600; default 120, 0 skips recovery).

Images are matched using captured URL aliases and explicit page relationships, including responsive/lazy-load candidates and links from previews to full-size display copies. This works across publishers without hostname or filename rules. Existing captures are reused before network recovery, captions and figure links are retained, and redundant display copies are removed only when their content has been preserved. Distinct image query parameters remain distinct. If recovery is exhausted, the export retains an unavailable-image marker, caption, and source link; image warnings appear in the existing status area and logs without additional toast notifications.

The popup status area shows saved and skipped counts, the active stage and site, and elapsed time. **Finish available** builds a bundle from completed articles and stops unfinished work. **Retry skipped** reuses completed articles and retries the remaining sources. If translation fails, **Export without translation** downloads the saved articles untranslated. The popup shows a banner while translation is on. Browser queueing does not consume article processing slots. Browser image capture and cleanup have bounded waits; each source conversion has a 180-second overall deadline, configurable through `source_timeout_seconds` in the API or `--source-timeout-seconds` in the CLI.

Completed articles and job metadata are checkpointed under `~/.local/state/dala/jobs` (override with `DALA_JOB_STATE_DIR`). After a server restart, interrupted jobs can be retried from these checkpoints. Browser cookies, captured page HTML, and API keys are not stored in job metadata; retries after restart may need a fresh browser capture or credentials from the environment. Extracted article content and images are stored privately until the job retention period expires (two hours by default). This does not change localhost binding or the existing CORS policy.

## Extension Options

The extension has a compact popup for common choices and an Options page for server, diagnostics, and advanced behavior.

The Queue tab uses tightly spaced rows with a compact page title and URL for each item. Select individual rows or use **All**, then **Delete selected** to remove a batch; each row also has a remove button. Titles are saved when adding current/selected/all tabs or using queue shortcuts/context menus. When a right-clicked link has generic text such as “33 comments” on Hacker News or Reddit listings, Dala uses the listed item’s headline instead. Older and pasted URLs use an open tab’s title when available, otherwise a readable URL label. **Paste or edit URLs** opens the automatic-saving raw URL editor; editing retained URLs preserves their saved title and timestamp. Queue selection only controls deletion; **Download Bundle** includes every remaining item.

Right-click a page or link for **Add to Dala Queue**, **Add selected tabs to Dala Queue**, or **Download with Dala** (the browser may group these under Dala). These actions also appear over selected text, images, media, and editable fields. A link targets its destination; other contexts use the current page. In Firefox, the same actions appear when you right-click a tab in the tab strip and apply to that tab. Chrome does not offer tab-strip menus to extensions. Menu entries are restored when the browser or extension background starts.

<details>
<summary>Extension options reference</summary>

| Option | What it does | When to use it |
| --- | --- | --- |
| **Server URL** | Chooses the Dala backend used by popup checks, helper parsing, jobs, downloads, and cancellation. | LAN/remote server workflows; leave as localhost for normal desktop use. |
| **No Comments** | Skips downloading comments. | Article-only output from HN, Reddit, Substack, WordPress, or YouTube. |
| **Comments Only** | Skips the main article body. | Ask HN, Reddit, or discussion-first reading. |
| **Text Only** | Removes images. | Smaller/faster output. |
| **Image Size** | Compact, Balanced, or Full image mode. | Compact for small e-reader EPUBs; Full when size is less important. |
| **Grayscale Images** | Converts images to grayscale. | Monochrome e-ink readers. |
| **Archive.org** | Forces Wayback Machine lookup. | Dead links or broken live pages. |
| **AI Summary** | Adds a 3-5 paragraph summary. | Long articles or transcripts; requires an API key. |
| **Translation** | Translates article text with an LLM, Google Translate, or an LLM with Google Translate fallback. | Bilingual reading or translated-only output. |
| **Video Thumbnails** | Embeds periodic YouTube thumbnails. | Visual context for transcripts. |
| **Use Site Cookies** | Sends browser cookies to the backend. Defaults on only for local server URLs. | Forums, protected images, authenticated pages. |
| **Headless Browser Fallback** | Lets the server retry failed extraction in a background Chromium-compatible browser. | JavaScript-heavy, blocked, or difficult pages. |
| **Force Forum Driver** | Uses forum multi-page scraping. | XenForo/vBulletin-style threads. |
| **Forum Pages** | Downloads specific pages such as `1,3-5`. | Partial forum thread downloads. |
| **Max Pages** | Limits sequential forum crawling. | Avoid unexpectedly large downloads. |

The Options page also includes diagnostics for server version, Playwright/headless browser/profile status, PDF availability, retained jobs, cleanup retention, and the last conversion status/error. If PDF is unavailable, the extension disables PDF output and falls back to EPUB.

</details>

## CLI Recipes

```bash
# Save one article
uv run dala "https://example.com/article"

# Save multiple URLs into one EPUB
uv run dala -i links.txt --bundle --bundle-title "Weekend Reading"

# Save all discovered posts from August 2025
uv run dala --start-date 2025-08 --end-date 2025-08 "https://example.wordpress.com/"

# Save a forum thread with cookies exported from your browser
uv run dala --forum --cookie-file cookies.txt --max-pages 5 "https://forum.example.com/thread"

# Basic YouTube transcript cleanup, no API key required
uv run dala "https://www.youtube.com/watch?v=VIDEO_ID"

# Prefer auto-generated captions and include YouTube comments
uv run dala --yt-auto --yt-max-comments 50 "https://www.youtube.com/watch?v=VIDEO_ID"

# Use an LLM for transcript cleanup
uv run dala --llm "https://www.youtube.com/watch?v=VIDEO_ID"

# Add an AI summary
uv run dala --summary "https://example.com/article"

# Add bilingual Spanish translation under each paragraph
uv run dala --translate es --translation-display underneath "https://example.com/article"

# Keep only translated text
uv run dala --translate es --translation-display replace "https://example.com/article"

# Include comments/forum text in translation
uv run dala --translate es --translation-scope all-readable "https://example.com/article"

# Compact grayscale images for a small e-reader EPUB
uv run dala --image-preset compact --image-color grayscale "https://example.com/article"

# Full-size images, but fail before writing if the bundle gets too large
uv run dala --image-preset full --max-bundle-images 250 --max-image-bytes-mb 200 -i links.txt --bundle

# Smoke-test translation configuration
uv run dala --translate es --test-translation-provider "Hello world"
```

## CLI Reference

<details>
<summary>Full CLI flag reference</summary>

| Flag | Description |
| --- | --- |
| `-o`, `--output PATH` | Output filename. |
| `--format epub\|pdf` | Output file format. |
| `--pdf-preset document\|ereader` | PDF layout preset. |
| `--pdf-page-size letter\|a4\|kobo_clara` | PDF page size. |
| `--bundle` | Combine input URLs into one anthology EPUB/PDF. |
| `--bundle-title "..."` | Set the anthology title. |
| `--bundle-author "..."` | Set the anthology author. |
| `-i`, `--input-file PATH` | Read URLs from a file, one per line. |
| `--no-article` | Skip the article body. |
| `--no-comments` | Skip comments. |
| `--no-images` | Text-only output. |
| `--image-preset compact\|balanced\|full` | Image optimization and budget preset. Balanced is default; compact uses smaller 720px WebP assets. |
| `--image-color color\|grayscale` | Keep color or convert images to grayscale. |
| `--max-bundle-images N` | Override the image count budget before EPUB/PDF write. |
| `--max-image-bytes-mb N` | Override the optimized image byte budget before EPUB/PDF write. |
| `-a`, `--archive` | Force Internet Archive lookup. |
| `--css PATH` | Inject custom CSS. |
| `--max-depth N` | Limit recursive comment depth. |
| `--forum` | Force the forum driver. |
| `--max-pages N` | Limit forum pages. |
| `--max-posts N` | Limit forum posts. |
| `--pages 1,3-5` | Download specific forum pages. |
| `--cookie-file cookies.txt` | Load Netscape-format cookies for CLI authentication. |
| `--start-date DATE` | Discover posts on/after `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`. |
| `--end-date DATE` | Discover posts on/before `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`. |
| `--date-fallback auto\|shallow\|metadata\|full` | How hard to work to find post dates during discovery. |
| `--include-undated` | Include discovered posts with no date. |
| `--max-discovery-pages N` | Maximum listing/archive pages to scan. |
| `--max-discovered-posts N` | Maximum post candidates to discover. |
| `--browser` | Fetch with a headless Chromium-compatible browser. |
| `--browser-extension PATH` | Load an unpacked Chromium-compatible extension with `--browser`. |
| `--browser-profile PATH` | Reuse a browser user data directory with `--browser`. |
| `--browser-executable PATH` | Use a specific Chrome/Edge/Brave/Chromium executable. |
| `--headed` | Show the browser window for login/debugging. |
| `--browser-timeout-ms N` | Browser navigation timeout. |
| `--browser-wait-until load\|domcontentloaded\|networkidle\|commit` | Playwright navigation wait condition. |
| `--browser-settle-ms N` | Extra delay after navigation before capture. |
| `--browser-challenge-action archive\|user_browser\|warm` | Bot-challenge behavior. |
| `--llm` | Use AI to format/clean text, mainly transcripts. |
| `--llm-provider auto\|gemini\|openrouter\|openai` | Choose the LLM API family. |
| `--llm-model MODEL` | Choose the LLM model. |
| `--api-key KEY` | API key override. Prefer `.env` or shell secrets for normal use. |
| `--summary` | Generate an AI summary. |
| `--translate LANG` | Translate text to a target language. |
| `--translation-provider llm\|llm-google\|google` | Choose translation provider. `llm-google` falls back to Google Translate when the LLM fails. |
| `--translation-source LANG` | Source language; default `auto`. |
| `--translation-display underneath\|side-by-side\|popup-footnote\|replace` | Translation layout. Popup footnotes are EPUB-only. |
| `--translation-scope article\|article-captions\|all-readable` | Translate article only, article plus captions, or all readable text including comments/forums. |
| `--translation-glossary PATH` | Preserve/map terms using `source=target` lines. |
| `--no-translation-cache` | Disable persistent translation cache. |
| `--clear-translation-cache` | Remove the persistent translation cache. |
| `--test-translation-provider TEXT` | Translate a short text and print the result without downloading. |
| `--yt-lang en,es` | Preferred YouTube transcript languages. |
| `--yt-auto` | Prefer auto-generated YouTube captions. |
| `--yt-timestamps` | Link the first caption in each minute to its position on YouTube. In the browser extension, enable **Link Transcript Timestamps** under **YouTube Settings**. |
| `--thumbnails` | Embed periodic YouTube thumbnails. |
| `--yt-max-comments N` | Maximum YouTube comments. |
| `--yt-sort top\|new` | YouTube comment sort order. |

</details>

## Configuration

### LLM configuration precedence

**Use LLM for YouTube Transcripts** edits the formatting of existing captions.
The same provider, model, and key settings apply to AI summaries and to translation when its provider is set to LLM.

With the extension set to **Auto** and the model and key fields left blank, Dala uses the first configured provider in this order. Gemini, OpenRouter, then OpenAI. Each request goes to a single provider. A specific model ID can direct Auto to its provider. An API key entered in the extension replaces the server keys for that request.

Use **Custom** to enter an exact model ID. The extension uses the selected provider's built-in default when the model is blank. On the CLI, use `--llm-provider` and `--llm-model` to choose explicitly.

### Environment variables

Create `.env` in the project root for persistent local settings. Do not commit it.

```env
# AI / LLM keys
GEMINI_API_KEY=your-gemini-api-key
OPENROUTER_API_KEY=your-openrouter-api-key
OPENAI_API_KEY=your-openai-api-key

# Default CLI provider
LLM_PROVIDER=auto

# Headless browser fallback
DALA_BROWSER_EXECUTABLE=/path/to/chrome-or-chromium
DALA_BROWSER_PROFILE_DIR=/path/to/dala-browser-profile
DALA_BROWSER_EXTENSION_PATH=/path/to/unpacked-extension

# Translation speed tuning
DALA_GOOGLE_TRANSLATE_CHUNK_SIZE=5
DALA_GOOGLE_TRANSLATE_CONCURRENCY=5
DALA_TRANSLATION_CONCURRENCY=3

# Server job cleanup
DALA_JOB_RETENTION_SECONDS=7200
DALA_JOB_CLEANUP_INTERVAL_SECONDS=300
```

## Where Files Are Saved

| Workflow | Default output location |
| --- | --- |
| CLI | Current working directory, unless `--output` is set. |
| Browser extension download | Browser Downloads folder, optionally under the configured Download Subfolder. |
| Server save directory set | The absolute path configured on the server machine. |
| Always Archive enabled | `exports/` inside the Dala project. |
| Failed browser download with server archive | Server copy remains available from the job/download endpoint until cleanup. |

CLI and extension outputs use the same title-based naming helpers where possible, but browser downloads may additionally apply browser-specific conflict renaming.

## Platform-Specific Installation

Dala is primarily tested on Linux and Android/Termux. Windows and macOS should work with the packaged installers or the manual `uv` commands below.

Git is not required when installing the published package with `uv tool install dala`. It is only needed for source-checkout development.

The GitHub release asset `dala-installers-vVERSION.zip` contains:

- `installers/`: double-click or terminal installers for desktop users
- `scripts/`: lower-level install/update scripts
- `launchers/`: templates that start the installed `dala-server`
- `android/`: Termux notes and Termux:Widget start/stop/status shortcuts

The installers install or update the Python server from PyPI, install `uv` only if it is missing, optionally add headless browser support, and do not install the browser extension.

If a GitHub release includes a Python wheel such as `dala-VERSION-py3-none-any.whl`, it is mainly an exact-version/offline testing artifact. On desktop platforms you can install it with:

```bash
uv tool install --force "./dala-VERSION-py3-none-any.whl[server]"
```

The wheel includes the CLI, with the server available through the `server` extra. For normal desktop installs, prefer `uv tool install "dala[server]"` or the installer bundle. For Android/Termux, prefer the Termux installer because it handles native packages, constraints, storage setup, and known `uv` limitations.

### macOS

Recommended: unzip `dala-installers-vVERSION.zip`, then right-click `installers/Install or Update Dala.command` and choose **Open**. The installer prompts for optional headless browser support and creates `Start Dala Server.command` on the Desktop when possible.

Manual install:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
uv tool install "dala[server]"
dala-server
```

Headless browser/PDF support:

```bash
./scripts/install-dala.sh --headless-browser
```

<details>
<summary>Start Dala automatically with launchd</summary>

Find the installed server path:

```bash
command -v dala-server
```

Create `~/Library/LaunchAgents/com.dala.server.plist`, replacing `/Users/YOU/.local/bin/dala-server` with that path:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.dala.server</string>
    <key>ProgramArguments</key>
    <array>
        <string>/Users/YOU/.local/bin/dala-server</string>
        <string>--no-open</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>/tmp/dala.log</string>
    <key>StandardErrorPath</key>
    <string>/tmp/dala.err</string>
</dict>
</plist>
```

Load it:

```bash
launchctl load ~/Library/LaunchAgents/com.dala.server.plist
```

</details>

### Windows

Recommended: unzip `dala-installers-vVERSION.zip`, then double-click `installers\Install or Update Dala.bat`. It runs the PowerShell installer, prompts for optional headless browser support, and creates `Start Dala Server.bat` on the Desktop when possible.

Manual install from PowerShell:

```powershell
powershell -c "irm https://astral.sh/uv/install.ps1 | iex"
uv tool install "dala[server]"
dala-server
```

If you see an execution policy error, run:

```powershell
Set-ExecutionPolicy RemoteSigned -Scope CurrentUser
```

Headless browser/PDF support:

```powershell
.\scripts\install-dala.ps1 -HeadlessBrowser
```

<details>
<summary>Start Dala automatically from the Startup Folder</summary>

Use `launchers/Start Dala Server.bat`, or create `start_dala.bat`:

```bat
@echo off
dala-server
```

Press `Win + R`, enter `shell:startup`, and add a shortcut to `start_dala.bat`.

</details>

### Linux

Recommended: unzip `dala-installers-vVERSION.zip`, then run:

```bash
sh "installers/Install or Update Dala.sh"
```

Manual install:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
uv tool install "dala[server]"
dala-server
```

Headless browser/PDF support:

```bash
./scripts/install-dala.sh --headless-browser
```

Dala can auto-detect `chromium`, `google-chrome`, `microsoft-edge`, or `brave-browser` from `PATH`. A `.desktop` launcher template is available at `launchers/dala-server.desktop`; if your desktop environment cannot find `dala-server`, edit `Exec=` to the absolute path from `command -v dala-server`.

<details>
<summary>Start Dala automatically with systemd</summary>

Find the installed server path:

```bash
command -v dala-server
```

Create `~/.config/systemd/user/epub_server.service`:

```ini
[Unit]
Description=Web to ebook Python Server
After=network.target

[Service]
ExecStart=/home/YOU/.local/bin/dala-server --no-open
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
```

Enable it:

```bash
systemctl --user enable --now epub_server
```

</details>

### Android / Termux

Termux does not use the desktop installer bundle. Use the shell installer; it detects Android/Termux and uses Termux Python plus `pip --user` instead of `uv tool install`:

```bash
pkg update
pkg install python python-pip curl
curl -fsSLo install-dala.sh https://raw.githubusercontent.com/anaxonda/dala/main/scripts/install-dala.sh
sh install-dala.sh
dala-server --no-open
```

Open `http://127.0.0.1:8000/` manually, or point Firefox for Android plus the Dala extension at the local Termux server.

Optional Termux:Widget shortcuts are in `android/`; copy them into `~/.shortcuts/dala/` after installing Dala if you want home-screen start/stop/status buttons.

Why not `uv tool install` on Termux? Termux can package `uv`, but current `uv` releases can fail while inspecting Android Python with `Unknown operating system: android`. `uv pip` has the same limitation on affected devices. The installer avoids that path.

The installer also installs Termux `python-lxml` and `python-pillow` packages and uses a small constraints file for the server stack. Without that, PyPI may try to build heavy native dependencies such as `lxml`, `Pillow`, or `pydantic-core` from source on Android.

Re-running the installer is fast when Dala is already installed. To update Dala, run:

```bash
sh install-dala.sh --upgrade
```

If the installer reports broken `pip`, repair Termux Python packages and rerun it:

```bash
pkg update
pkg install python python-pip
pkg reinstall python-pip
sh install-dala.sh
```

If you want a source checkout on Android, install with `pip --user` from the checkout:

```bash
pkg install git python
git clone https://github.com/anaxonda/dala.git
cd dala
pip install --user -e '.[server]'
python -m dala.server --no-open
```

## sites.yaml Customization

You can define custom extraction rules for specific websites in `sites.yaml` at the project root. YAML config support needs PyYAML; install `dala[config]` if you use custom YAML profiles. Packaged defaults do not need PyYAML, and JSON config files can be loaded without extra dependencies.

```bash
uv tool install --force "dala[server,config]"
```

```yaml
- name: "The New York Times"
  domains:
    - "nytimes.com"
  content_selector: "article#story"
  remove:
    - "#top-wrapper"
    - ".ad-container"
    - "div[data-testid='recirculation']"
```

- `content_selector`: CSS selector for the main article text.
- `remove`: CSS selectors to strip before EPUB/PDF generation.

## Troubleshooting

### The extension says the server is offline

Start the backend:

```bash
uv run dala-server
```

Then open `http://127.0.0.1:8000/ping`.

### The EPUB downloads but images are missing

- For logged-in pages, enable **Use Site Cookies** and make sure the page is readable in your browser.
- Try **Full** image mode if a site uses unusual thumbnails or lazy-loaded images.
- For forums, enable **Force Forum Driver** and keep **Use Site Cookies** enabled.

### PDF option is disabled

Install headless browser support:

```bash
uv tool install --force "dala[server,browser]"
dala-setup-browser
```

For a source checkout, use `uv sync --extra browser` and `uv run dala-setup-browser`. Restart the server and check `http://127.0.0.1:8000/`.

### Headless browser fallback fails

Use headed mode to debug login, bot challenges, or extension loading:

```bash
uv run dala --browser --headed "https://example.com/article"
```

If an interactive bot challenge appears, solve it in your normal browser and run the extension from the readable tab.

### Android / Termux install fails

```bash
pkg update
pkg install python python-pip curl
pkg reinstall python-pip
sh install-dala.sh
```

Avoid `uv tool install` and `uv pip` on Termux if they fail with `Unknown operating system: android`; use the installer path from [Android / Termux](#android--termux).

### Translation fails

- Confirm the API key is present in `.env`, the extension settings, or the shell.
- Run `uv run dala --translate es --test-translation-provider "Hello world"`.
- For Google Translate, confirm `deep-translator` is installed through the normal project dependencies.
- LLM rate limits (HTTP 429) wait for the provider's cooldown up to two minutes. Use `--translation-provider llm-google` to continue with Google Translate after LLM failures.

## Architecture

```text
Browser extension or CLI input
    |
Driver selection
    |
HTML, transcript, comment, or forum extraction
    |
Image fetching, cleanup, optimization, and budgeting
    |
EPUB/PDF generation
    |
Browser download, CLI output, or server archive
```

- `dala/drivers/`: source-specific extraction for HN, Reddit, Substack, YouTube, WordPress, forums, and generic articles.
- `dala/core/`: shared extraction, browser fallback, image processing, translation, discovery, job, and writer logic.
- `server.py`: FastAPI backend used by the extensions and async job flow.
- `firefox_extension/` and `extension_chrome/`: browser clients for page capture, queueing, options, and downloads.

## Release Checklist

Dala releases now have two distribution channels:

- **PyPI:** publish the Python package so users can run `uv tool install dala`.
- **GitHub Releases:** attach browser extensions and the easy installer bundle.

Expected GitHub release assets:

```text
dala-chrome-vEXTENSION_VERSION.zip
dala-firefox-vEXTENSION_VERSION.xpi  # AMO-signed
dala-installers-vPYTHON_PACKAGE_VERSION.zip
```

If only the Python package/installers changed, extension assets may keep the previous extension version. State that explicitly in the release notes.

Build the unsigned extension packages and installer bundle with:

```bash
./package_extensions.sh
```

Then replace the unsigned Firefox XPI with the AMO-signed XPI before publishing the GitHub release. The installer bundle should be attached to the release page so nontechnical users can download the double-click installers without cloning the repository.

## Roadmap

### Planned

- Markdown output for note-taking apps.
- Translation polish, provider quality controls, and review tooling.
- More fixture-based tests for brittle extraction heuristics.
- Better progress reporting for long bundles.

### Ideas

- Crawler mode with same-domain/main-content guardrails.
- RSS feed ingestion.
- More date-range archive patterns.
- HN/Reddit index filtering by points, dates, or comment counts.

## Security and Privacy Notes

- The extension can send the current page HTML and captured page assets to the Dala backend.
- When **Use Site Cookies** is enabled, the extension can send site cookies to the backend so it can fetch protected images or attachments.
- Keep the backend bound to `127.0.0.1` unless you intentionally configure LAN or remote access.
- Only enable cookie sharing for a backend you control and trust.
- Do not expose the Dala server directly to the public internet.
- API keys in the extension or `.env` are secrets. Do not commit `.env`.
- Dala is intended to process pages you are allowed to access. Use authenticated capture and headless browser fallback responsibly.

## License

[MIT](LICENSE)
