# Dala for epub-tools

Vendor [dala.js](https://anaxonda.github.io/dala/lib/dala.js) and [capture.js](https://anaxonda.github.io/dala/lib/capture.js) together in one directory. Pin the module’s exported Git commit and hash both files. Only the bookmark loads the second file, relative to the imported module. No build-time or runtime dependency on the Dala server is needed.

```js
import * as dala from './vendor/dala/dala.js'

const page = await dala.capture(url, { signal })
const { epub, omitted } = await dala.makeEpub([page], {
  title: 'Weekend reading', images: 'balanced', signal,
  onProgress(done, total, message) { showProgress(done, total, message) }
})
const printDocument = await dala.printHtml(epub, 'a4', { signal })
```

## Shell window

- `version` is the build checkout’s full commit ID. `describe()` returns the version, function names, arguments and supported page sizes, comment modes and image choices. Importing the module does no DOM work.
- Set the install link’s href to `bookmarklet(siteUrl)` with an absolute HTTP(S) shell address. Keep the supplied path, query and fragment. The receiving page must retain the added `__dala_receive` query parameter until it registers the listener.
- Call `const stop = receive(onPage, onError?)` on shell startup. The callback receives one Capture and can return a promise. Save the capture before resolving. The listener acknowledges receipt and reports errors to the optional callback. Call `stop()` on teardown. A normal visit has no pending hand-off. The shell owns storage and the success UI.
- `extensionPresent()` reports the extension’s page marker. An explicit shell bookmark still sends to that shell. Dala’s own install page keeps its extension shortcut. When publisher CSP blocks capture.js the bookmark tries an inline copy. A blocked bookmark, popup or isolated opener can prevent transfer.

## Page or dedicated module worker

All three calls return promises. Job options include `signal` for cooperative cancellation and `onProgress(done, total, message)`. The page and book calls accept `fetcher(url, init) => Promise<Response>` for article, feed and media requests. Forward the signal. The default fetch omits credentials and referrer. Provider calls are separate.

- `capture(url, job?)` returns a structured-cloneable Capture. Pass it through intact. A basic recorded capture is `{url, html}`. Some sources carry additional responses or images. HN item URLs use the public discussion API. A blocked, failed or empty read raises `cors` with advice to open the page and use the bookmark or extension.
- `makeEpub(captures, options?)` returns `{epub: Uint8Array, omitted: Array<{url, what, why}>}`. Show omissions even when a book succeeds. They describe skipped pages, unavailable linked articles and missing image counts. Workers use a private parser and raster canvas where available. SVG rasterization needs the window path.
- `printHtml(epub, pageSize?, job?)` accepts Dala EPUB bytes and returns a complete HTML string for the shell to print. Supported sizes are `letter` (default), `a4` and `ereader`. The shell opens the print dialog.

Book options include `title`, `comments` (all, none or only), `hnLookup`, `archive`, `thumbnails`, `images` (full, balanced by default, compact or none), `grayscale`, `dates: {start, end, newestFirst}` for feed discovery with YYYY-MM-DD bounds and `forum: true` or `{pages, maxPages}` with a page list string.

For optional AI work pass `summary: {provider, model, key}` or use `summary: true` to reuse the translation service. `translation` takes the same service fields plus `targetLanguage`, optional `sourceLanguage`, `glossary`, `display` (underneath, side_by_side, popup_footnote or replace) and `scope` (article-captions, article or all-readable). Choose OpenRouter, OpenAI, Gemini or Local with its own `endpoint`. Google is a separate keyless translation choice. Pass keys per call. The bundle disables translation caching.

Handle Error objects by `code` and show `message`. Codes include `cors`, `url`, `handoff`, `empty`, `content`, `rate-limit`, `key`, `credit` and `cancelled`. Individual optional resource failures can instead appear in omissions.

## Verify

From a clean Git checkout run `cd web && npm ci && npm run check && npm run test:lib`. Set CHROMIUM if the headless executable is outside /usr/bin/chromium. The tests import build/site/lib/dala.js in a page and worker, make and inspect a recorded book, print it, check media processing and exercise a second origin with and without script restrictions. Pages publishes build/site on browser-engine pushes touching web. Release tagging remains on hold.
