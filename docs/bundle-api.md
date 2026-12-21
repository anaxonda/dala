# Dala for epub-tools

Vendor [dala.js](https://anaxonda.github.io/dala/lib/dala.js) and [capture.js](https://anaxonda.github.io/dala/lib/capture.js) together in one directory. Pin the module’s exported Git commit and hash both files. For PDF import, pin the three additional files below from the same build. Only the bookmark loads the second file, relative to the imported module. No build-time or runtime dependency on the Dala server is needed.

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
- Call `const stop = receive(onPage, onError, {appName: "My list"})` on shell startup. The last two arguments are optional. Pass `undefined` for an unused error callback. The publisher shows “Sending to My list…” during transfer. The default name is `epub-tools`. The callback receives one Capture and can return a promise. Save the capture before resolving. The listener acknowledges receipt and reports errors to the optional callback. Call `stop()` on teardown. A normal visit has no pending hand-off. The shell owns storage and its own success UI.
- The saved bookmark is about 9 KB, depending on the shell and script URLs. It shows progress on the publisher and confirms success only after acknowledgement. If the publisher stays visible, **Open list** focuses the receiver or opens the shell if the receiver closed. Existing loaders get feedback when they load the updated `capture.js`. Replace the bookmark for immediate feedback and for pages that block the hosted script.
- `extensionPresent()` synchronously checks the version marker or a legacy Dala marker. `await extensionInfo(timeoutMs = 500)` returns `{version, capabilities}` or `null` after the timeout or in a worker. Current versions advertise `capture`, `cookies`, `tabs` and `capture-url`. This is a setup hint. A page can imitate it. The extension checks its own approved-site list for each request.
- A shell bookmark sends to that shell. Dala’s own install page keeps its extension shortcut on approved sites. When publisher CSP blocks capture.js the bookmark tries an inline copy. A blocked bookmark, popup or isolated opener can prevent transfer.

## Setup check

The unpacked extension sets `document.documentElement.dataset.dalaExtension` to its manifest version on https://anaxonda.github.io/epub-tools/ and https://anaxonda.github.io/dala/ including subpaths. Its settings include **Sites that may use this extension**. Add one HTTP(S) address per line. The scheme, host and port must match. A path limits access to that path and its descendants. An origin alone enables the whole site. Saving the list updates open pages. Elsewhere the extension neither marks the page nor answers page messages. Users can still invoke the toolbar and shortcuts on ordinary articles.

On approved pages the extension replies to same-window, same-origin `{type:"dala:ping"}` messages with `{type:"dala:pong", version, capabilities}`. Use the helper above to handle startup timing and cleanup.

Open [Bookmarklet test page](https://anaxonda.github.io/dala/lib/bookmarklet-test.html) and ask the user to tap the shell bookmark there. Register `receive()` on the shell as usual. Record success only for a capture whose `url` matches the test page and whose `via` is `"bookmarklet"`. The setup page is public. Dala rejects pasting its URL with `code: "cors"` and instructions to open the page. The extension’s own toolbar adds to its own queue.

New captures include `via` with the value `"paste"` from `capture()`, `"bookmarklet"` from the normal bookmark or its CSP fallback, or `"extension"` from extension capture. Older captures without this field are still accepted.

## Capture a URL with the extension

Call `extensionCapture(url, {signal, onStatus})` from the top-level window of an approved site. This works with an extension that advertises the `capture-url` capability. Call it when the reader chooses to capture a URL with the extension.

```js
const info = await dala.extensionInfo()
if (info?.capabilities.includes('capture-url')) {
  const page = await dala.extensionCapture(url, {
    signal,
    onStatus(status) { if (status === 'capturing') showStatus('Capturing with Dala…') }
  })
  await saveCapture(page)
}
```

The extension first looks for an open tab with a matching URL, ignoring the fragment. Otherwise it makes a direct browser request using the **Use site cookies** setting. An approved site can receive signed-in content from open tabs or credentialed requests. The call opens no tabs and uses no relay. The extension validates public destinations with Cloudflare DNS, sending the hostname only. The browser resolves the hostname separately, so a DNS change or split DNS can give it a different address. Approve only sites you trust, including other pages sharing their origin. The extension accepts HTTP(S) article URLs on default ports and refuses redirects on direct requests. If the site redirects, open the destination and capture its address.

Pass the complete returned Capture to `makeEpub`, including its `via: "extension"`, saved responses and available pictures. For an HN or Reddit link post the capture can include the linked article and its pictures with the discussion. If a linked article or picture is unavailable, show any omissions reported when exporting the book.

Allow up to 45 seconds per capture. The extension handles up to three concurrent requests and returns `blocked` when busy. Errors have a `code` of `blocked` for a page the extension could not read, `gone` for an unavailable page, `login` when the publisher requires sign-in, `timeout` when the deadline passes, or `unsupported` for an unsupported URL or environment. Aborting the supplied signal cancels the request and rejects with an `AbortError`. Skip older extensions. For a blocked public page, the shell can try its relay next, then offer to open the page. Never send a private link to the relay. For PDFs use `fromPdf`.

## Page or dedicated module worker

All three calls return promises. Job options include `signal` for cooperative cancellation and `onProgress(done, total, message)`. The page and book calls accept `fetcher(url, init) => Promise<Response>` for article, feed and media requests. Forward the signal. The default fetch omits credentials and referrer. Provider calls are separate.

- `capture(url, job?)` returns a structured-cloneable Capture. Pass it through intact. Both `capture()` and the `receive()` callback supply `title: string` (the URL if no title is available) and optional `comments: number`. A missing count means unknown. A known empty discussion has zero. HN counts include nested replies. Other counts come from explicit page metadata or recognized rendered comment rows and may be partial. No extra requests are made. Older captures without these fields remain valid. A basic recorded capture is `{url, html}`. Some sources carry additional responses or images. HN item URLs use the public discussion API. A blocked, failed or empty read raises `cors` with advice to open the page and use the bookmark or extension.
- `makeEpub(captures, options?)` returns `{epub: Uint8Array, omitted: Array<{url, what, label, why}>}`. Show omissions even when a book succeeds. Use `what` for code and `label` for display alongside `why`. The labels for `page`, `article` and `images` are “A page”, “The linked article” and “Pictures”. Workers use a private parser and raster canvas where available. SVG rasterization needs the window path.
- `printHtml(epub, pageSize?, job?)` accepts Dala EPUB bytes and returns a complete HTML string for the shell to print. Supported sizes are `letter` (default), `a4` and `ereader`. The shell opens the print dialog.

Book options include `title`, `comments` (all, none or only), `hnLookup`, `archive`, `thumbnails`, `images` (full, balanced by default, compact or none), `grayscale`, `dates: {start, end, newestFirst}` for feed discovery with YYYY-MM-DD bounds and `forum: true` or `{pages, maxPages}` with a page list string.

For optional AI work pass `summary: {provider, model, key}` or use `summary: true` to reuse the translation service. `translation` takes the same service fields plus `targetLanguage`, optional `sourceLanguage`, `glossary`, `display` (underneath, side_by_side, popup_footnote or replace) and `scope` (article-captions, article or all-readable). Choose OpenRouter, OpenAI, Gemini or Local with its own `endpoint`. Google is a separate keyless translation choice. Pass keys per call. The bundle disables translation caching.

Handle Error objects by `code` and show `message`. Codes include `cors`, `url`, `handoff`, `empty`, `content`, `rate-limit`, `key`, `credit` and `cancelled`. Individual optional resource failures can instead appear in omissions.

## PDF input

Vendor [pdf.min.mjs](https://anaxonda.github.io/dala/lib/pdf.min.mjs), [pdf.worker.min.mjs](https://anaxonda.github.io/dala/lib/pdf.worker.min.mjs) and [pdfjs-LICENSE.txt](https://anaxonda.github.io/dala/lib/pdfjs-LICENSE.txt) beside `dala.js`. These are Mozilla PDF.js 6.5.438 under Apache-2.0. Use the Dala copies of both modules together. They include the legacy build for browsers without Uint8Array.toHex or Map.getOrInsert and add Promise.withResolvers when missing in the page or worker. Serve both modules with a JavaScript MIME type and permit `script-src 'self'` and `worker-src 'self'`. Dala loads them only for PDF input. Parse in the browser window so PDF.js can start its own same-origin worker. The resulting capture can be sent to a book-building worker.

```js
const capture = await dala.fromPdf(await file.arrayBuffer(), {
  name: file.name, signal, onProgress
})
const { epub, omitted } = await dala.makeEpub([capture], { signal })
```

`fromPdf(bytes, {url?, name?, signal?, onProgress?} = {})` accepts an ArrayBuffer or Uint8Array and returns a Promise of one Capture. It keeps the caller's bytes intact. Pass a public HTTP(S) URL to include the original source. For a local file, keep the generated queue identifier private. Display the capture title. No PDF bytes go to the relay for a file import.

For a link, use `await dala.capture(url, {fetcher, signal})` with an optional consented relay fetcher. The server must return `application/pdf`. A viewer hand-off can supply just `{url, via, pdfUrl:true}`. Pass it intact to `makeEpub` with the same fetcher or call `capture` in the window before sending it to a worker. See [viewer fallbacks](pdf-viewers.md). Use a file drop when the viewer blocks bookmarklets or a link needs private access.

Limits are 50 MB directly, 10 MB through the relay, 1,000 pages and eight million text characters. Error code `pdf` includes “This PDF has no text layer.” for scans. This extracts text and links. Equations, columns, notes and tables depend on the PDF's encoding and layout. No OCR or embedded illustration extraction. [Five finished comparisons](parity-pdf.md).

## Printing under a strict content policy

The default print document still includes its CSS. For a shell that requires `style-src 'self'`, generate one same-origin CSS file per paper size at build time. The synchronous `printCss(pageSize?)` export works in Node and defaults to Letter.

```js
import { writeFile } from 'node:fs/promises'
import { describe, printCss } from './vendor/dala/dala.js'

for (const size of describe().pageSizes) {
  await writeFile(`dist/print-${size}.css`, printCss(size))
}
```

At runtime resolve the URL against the shell’s deployment directory. Supply the absolute HTTP(S) URL to the worker or page.

```js
const size = 'a4'
const stylesheetUrl = new URL(`./print-${size}.css`, document.baseURI).href
const html = await dala.printHtml(epub, size, { stylesheetUrl, signal })
frame.srcdoc = html
```

With `stylesheetUrl`, the returned HTML links that file and contains no inline styles. Its policy names the stylesheet’s origin explicitly for Firefox srcdoc compatibility and allows embedded data images. Allow the frame and those resources in the shell’s own policy. Wait for the frame’s load event before printing. The same HTML works in a blob frame.

## Verify

From a clean Git checkout run `cd web && npm ci && npm run check && npm run test:lib`. Run `node library-test.mjs firefox` for the same module and print checks with Playwright Firefox. Set CHROMIUM if the headless executable is outside /usr/bin/chromium. The tests import build/site/lib/dala.js in a page and worker, make and inspect a recorded book, print it, check media processing and exercise a second origin with and without script restrictions. Pages publishes build/site on browser-engine pushes touching web. Release tagging remains on hold.

## Linked stories and discussion queues

Keep the complete Capture from each callback. Pass both the HN or Reddit thread and the separately captured article to `makeEpub` in either order. A successfully extracted match supplies the article HTML, saved responses and pictures. Its chapter precedes the discussion. Unrelated captures retain their own chapters in queue order. Without the article, an inaccessible HN link still produces an article notice and an omission alongside the comments.

For HN and Reddit queue rows, call `linkedStatus(threadCapture, captures)` after every add or removal. It returns `undefined` for extension captures and pages without an external story. Otherwise it returns `{url, ready, label, hint?}`. Display the label as a link to the article when missing. A check means the queue has a matching capture. It does not make a network request.

```js
const status = dala.linkedStatus(row.capture, rows.flatMap(r => r.capture ? [r.capture] : []))
if (status) {
  const note = document.createElement(status.ready ? 'span' : 'a')
  note.textContent = status.label
  if (!status.ready) {
    note.href = status.url
    note.target = '_blank'
    note.rel = 'noopener noreferrer'
  }
  detail.append(' · ', note)
  if (status.hint) detail.append(' · ', status.hint)
}
```

Matching ignores HTTP versus HTTPS, fragments, trailing slashes and common tracking parameters. It preserves article IDs and checks canonical and Open Graph URLs. A paste capture can record the response destination in `finalUrl`. The normal article fetch can also reveal a redirect during export. Unobservable redirects with no shared URL cannot be inferred offline.

Register `receive()` on the ordinary queue page as well as on incoming bookmarklet launches. When BroadcastChannel is available, a temporary receiver offers the capture to an existing tab on the same origin and path. After the chosen callback resolves, the receiver acknowledges the publisher and applies the afterForward preference described below. If no tab answers, the new tab keeps the queue. Call the returned cleanup function on teardown.

### Publisher verification

If the page still shows a browser check, the bookmarklet shows “Open the page, wait for the check to finish, then add it again.” on the publisher. It opens no receiver and sends no page. This check runs in the saved bookmark so it also works when external scripts are blocked. Replace older bookmarks to enable it.

### Bookmarklet article tab

The bookmarklet reserves the receiver and tries the article immediately, before it requests capture.js. It uses the external HTTP(S) story on an HN item or Reddit link post as a signal. The browser cannot wait for a cross-origin fetch and preserve the tap. Even a readable story may open. Extension downloads do not open a second tab.

Chromium can spend the only popup allowed by a tap on the receiver. If the second open fails, the publisher shows a dismissible panel with the host and two steps. The Open article button launches the page on a fresh tap. The × dismisses the panel. Neither control is copied into the book.

With the default Close preference, a newly opened receiver that forwards the thread successfully to an existing queue can use its own tab for the article instead of closing. This requires the first handoff from the HTTPS opener and an exact match between the requested HTTPS address and the thread’s external story. The receiver shows the instruction for two seconds, detaches its opener and replaces its own history entry. Keep, an unconfirmed handoff and a sole shell tab do not take this route. A manual open or dismissal cancels a pending automatic visit.

Use `linkedStatus` to show **Open article** with the host and the instruction to tap the bookmarklet there. The status becomes **Article ✓** after capture. For one omission with `what === "article"`, use `omitted[0].why` as the explanation and link to `omitted[0].url` with **Open article**. Avoid a second generic error heading.

**Replace the saved bookmark after updating the shell pin.** HN refuses the hosted script, so an old inline fallback cannot send the new blocked-popup signal. Old bookmarks still transfer the thread. Run `node story-tab-test.mjs`, `node bridge-test.mjs` and `node library-test.mjs` in web/ after building. The mobile regression test uses real touch events and re-enables Chromium’s popup blocker on a Pixel 7 profile.

### Touch browsers

The generated bookmark opens a receiver synchronously, before loading capture.js. It shows “Receiving…” while collecting the article, then navigates the reserved tab or reuses the listening queue. If the popup is refused, the retry is “Add to epub-tools” for the shell and “Add to Dala” for Dala. Replace previously installed bookmarks to guarantee reservation during the original tap. Older loaders can only attempt to open when the hosted script starts.

Run `node mobile-handoff-test.mjs` and `node mobile-handoff-test.mjs webkit` in web/ to check delayed capture with touch and a forced popup refusal. These use Pixel 7 and iPhone 13 browser profiles. They do not automate the address bar of a physical device.

### Closing a temporary receiver

In Settings → Bookmarklet, label the choice **After adding a page**. Call `dala.afterForward()` to initialize it. The default is `"close"` (Close the extra tab). Call `dala.afterForward("keep")` for Keep it open or `dala.afterForward("close")` to restore the default. The shell origin stores the value in localStorage under `dala.afterForward`. Existing `receive(onPage, onError?)` calls work unchanged.

Only a receiver opened by the sending publisher can close after another same-origin, same-path tab confirms it accepted the page. It displays “Added to your open list ✓” first. An ordinary shell tab and a receiver that holds the only queue stay open.

## Public URL relay

Dala’s public queue tries anonymous direct browser requests first. If a public page or picture is blocked, the queue asks whether to use its optional relay. After you agree, Cloudflare verifies your browser. The relay receives the URLs it fetches, including query strings, and may ask the Internet Archive for a snapshot. Dala displays the snapshot timestamp in UTC when it uses one. The queue shows a message if the relay reaches its daily limit. You can skip verification and capture an open page with Add to Dala.

An approved site with its own relay endpoint and Turnstile site key can use the same browser-window fetcher. Share one instance across capture and export to reuse its short-lived session.

```js
const config = dala.validateRelayConfig({
  url: relayUrl,
  turnstileSiteKey: siteKey
})
const fetcher = dala.relay({
  ...config,
  onSource({url, finalUrl, timestamp}) { showSnapshotDate(url, timestamp) },
  onError(error) { showRelayMessage(error.message) }
})
const page = await dala.capture(articleUrl, {fetcher, signal})
const {epub, omitted} = await dala.makeEpub([page], {fetcher, signal})
```

`dala.defaultRelayConfig` contains the shared Worker's address and public site key. `validateRelayConfig({url, turnstileSiteKey})` returns the normalized configuration or throws an Error. Enter the HTTPS Worker address without credentials, a query or a fragment. Use the public site key from the Turnstile widget. The check validates the format.

If the shell has already explained the public relay and obtained permission, it can pass these additional options.

```js
const fetcher = dala.relay({
  url: relayUrl,
  turnstileSiteKey,
  consented: true,
  appName: "epub-tools",
  addHint: "Open the page and tap the bookmarklet."
})
```

Only the boolean `true` skips the built-in notice and buttons. Turnstile still runs after a blocked eligible read. Its [interaction-only mode](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/) opens a verification dialog only when the reader needs to act. Escape dismisses the check. Abort the job to cancel an invisible check. The shell owns consent storage and should discard that fetcher when permission is withdrawn. Omitting `consented` keeps Dala's prompt.

`appName` changes the default “Add to Dala” action in error messages. A nonempty `addHint` takes precedence and supplies the whole advice sentence, including punctuation. These options apply to both thrown errors and `onError`. Error codes are unchanged.

The callback timestamp uses the Wayback `YYYYMMDDhhmmss` format in UTC. The fetcher exposes the destination in `Response.url` for resolving relative links. Allow `https://challenges.cloudflare.com` in `script-src` and `frame-src`, plus the relay and publishers in `connect-src`. [Cloudflare Turnstile CSP requirements](https://developers.cloudflare.com/turnstile/reference/content-security-policy/) Pass the job’s signal to let the user cancel the prompt or in-flight request. Public requests omit cookies and referrers. HN’s public API stays direct. The fetcher skips relaying local addresses and URLs that contain common credential parameters. Translation and summary requests go through their configured providers.

The browser extension first checks an open article tab and tries a direct request with the selected cookie setting. In browser-only mode, **Open blocked pages in a new tab** lets Dala wait briefly on the publisher, then open one public relay tab for the job if needed. That tab asks for consent and can be closed to skip the relay. The extension sends only the public URL to the relay tab and receives the returned page or picture. Publisher cookies and the relay session stay in their respective browser contexts. The queue identifies pages supplied by the public relay or a dated Wayback snapshot.

In the extension's **Relay** settings, turn relay fallback off or enter your own Worker address and Turnstile site key, then save. **Use the default** immediately restores and enables the shared relay. **Test** checks the entered Worker's `/usage` endpoint and shows whether the Worker is enabled and how much of its UTC daily budget it has used. [Run your own relay](https://github.com/anaxonda/dala/blob/browser-engine/docs/own-relay.md)
