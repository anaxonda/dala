# Can the bookmarklet replace master?

## Nine-row follow-up · 21 December 2026 UTC

The [latest 21-row set](parity-paired.md) combines nine new comparisons and twelve unchanged rows. The bookmarklet retained 96.2% of all master words and matched 124/146 picture files (84.9%). Its 20 successful books retained 97.8% of words with a median of 99.1% and matched 124/139 files. The extension retained 97.4% of words and matched 134/146. Five unmatched Wikipedia files in master contain HTML. Both browser paths show PNG previews and the Apollo map icon. Both now keep Cloudflare’s two hidden placeholders and Aeon’s separate cover rendition. The remaining ten bookmarklet-only picture losses and Smithsonian’s seven missing pictures are detailed in the [decision report](parity-report.md). No relay was used. The current bookmarklet measured 3,529 bytes. The measurements and installation details below describe earlier builds.

## Previous extraction round · 21 December 2026 UTC

**Keep the bookmarklet available and hold the merge.** Without a relay it retained 96.0% of all reference words and matched 126/150 pictures (84.0%), up from 90.5% and 104/144 (72.2%) in the first trial. On the 20 successful downloads it retained 97.6% of words and 126/143 pictures (88.1%). Median page retention rose from 97.6% to 99.1%. Thirteen pages reached 98%, up from nine. Eight passed the combined review, up from five. [All 21 fresh comparisons](parity-paired.md) · [Local EPUBs and chapter diffs](../parity-out/paired/index.html)

The extension retained 97.2% of words and 136/150 pictures across all attempts. Its ten additional matches were Simon Willison’s chart, six New Yorker pictures and three images in the article linked from the owner’s HN discussion. All ten remain outside the bookmarklet’s reach in these runs. Smithsonian failed on both paths and accounts for another seven. No relay was used or created in this round.

### Where the original 23 pictures went

The publishers served different assets across runs. To isolate recovery we compared each new book **also against the original master EPUB**, intersecting its unmatched paths with the original readability probes. Both browser paths recovered the same 14 of 23. The nine remaining file differences stay in the comparison. The increase of 22 in the fresh total is not a count of repairs.

| Original row | Recovered on each path | Cause and placement |
| --- | ---: | --- |
| 01 Guardian | 1/1 | Cleanup dropped a related-story card inserted after load. Its image now stays inline with the link. The fresh master omitted the card. |
| 08 Cloudflare | 3/5 | The inline fallback previously sent HTML alone. It now carries the byline portrait and both in-body illustrations. We left out an 8×8 placeholder and 1×1 spacer that accompany the real illustrations. |
| 09 Astral Codex Ten | 5/5 | Five reader portraits were outside the article body. Keep the footer with its counts before the discussion. If the rendered discussion alone pushes a tab over budget, trim that separate section and use the existing comments API. |
| 10 Experimental History | 4/4 | Four footer portraits appeared late. The extension waits up to 2.5 seconds for this Substack markup. Gallery images remain in the story and the shared caption appears once. |
| 12 History of the book | 0/3 | The European output chart, Commons and portal files named as SVGs in master contain HTML. Keep the rendered PNG previews at the chart and links. |
| 13 Apollo 11 | 0/3 | Commons and Wikisource also contain HTML under SVG names. Keep previews. Omit the interactive WikiMiniAtlas button while retaining location links. |
| 17 Julia Discourse | 1/1 | The leading card was in page metadata. It now precedes the first post. |
| 19 Aeon | 0/1 | Master stores the same Getty photo twice at 1000×626. Keep one copy with the lead. |

Neither a blanket size filter change nor a different responsive-image width was needed for these 23. Row 12 now has a different reference inventory. Two previously invalid files no longer count as misses against the fresh master.

### Handoff and installation

Nineteen pages delivered through a window. Dan Luu used file transfer. Smithsonian delivered nothing. Six pages blocked the loader (08, 12, 13, 14, 15, 23) and all six delivered using the inline fallback. The current 1,804-byte bookmarklet tries up to 24 article or main images from the publisher origin within five seconds and a 12 MB budget when the external script is blocked. Older bookmarks still load the updated script where allowed. **Replace an older bookmark to get the new inline image fallback on sites that block the script.** Code embedded in a saved bookmark cannot update itself on those pages.

For the new comparison, start with the original survey retained in `parity-out/bookmarklet/`. The last command checks the original 23 file identities. The first three can also run independently of that survey. Use a separate checkout to preserve a prior live run.

```sh
./package_extensions.sh
.venv/bin/python scripts/paired_live.py
.venv/bin/python scripts/paired_report.py
.venv/bin/python scripts/paired_recovery.py
```

## Historical evidence before the extraction fixes

[Original page-by-page results](bookmarklet-results.md) · [Open the local books, chapter diffs and picture inventories](../parity-out/bookmarklet/index.html)

**Keep the bookmarklet as a lightweight option. Hold the merge and defer the Worker.** Most pages yielded a useful book. Most did not match master under the existing file review rules. The most consequential losses were article text and pictures the page could already read. An image relay would address a much smaller part of the gap.

## Temporary Worker experiment · 20 December 2026

**The relay recovered seven of the 40 missing reference images (17.5%).** Applying these five paired results to the original 21-page set would raise finished matches from 104/144 (72.2%) to **111/144 (77.1%)**. The gain was 4.9 percentage points. The relay delivered useful illustrations but left the major article losses unresolved. Keep it optional if revisited.

[Open the five paired books and their master diffs](../parity-out/relay/index.html) · [Per-request timings](../parity-out/relay/timings.json)

| Page | Image requests served | Median ms | Sequential total ms | Images in EPUB, direct → relay | Matched master images, direct → relay |
| --- | ---: | ---: | ---: | ---: | ---: |
| [05 Simon Willison](../parity-out/relay/05-relay.html) | 5/5 | 312 | 1,827 | 0 → 5 | 0 → 1 of 1 |
| [08 Cloudflare blog](../parity-out/relay/08-relay.html) | 6/6 | 188.5 | 1,211 | 0 → 3 | 0 → 3 of 5 |
| [17 Julia forum](../parity-out/relay/17-relay.html) | 1/1 | 217 | 217 | 6 → 7 | 0 → 0 of 1 |
| [20 The New Yorker](../parity-out/relay/20-relay.html) | 9/9 | 142 | 1,658 | 0 → 3 | 0 → 3 of 6 |
| [22 WordPress](../parity-out/relay/22-relay.html) | 10/10 | 145.5 | 1,568 | 1 → 11 | 0 → 0 of 0 |
| **Total** | **31/31** | **162** | **6,481** | **7 → 29** | **0 → 7 of 13** |

**No tested image host blocked the Worker.** All 31 responses were HTTP 200 across six hosts, including the video thumbnail host on page 05. They contained 1,945,558 bytes. Median elapsed time was 162 ms, nearest-rank p95 was 418 ms and the range was 119–612 ms. Each timing runs from the browser fetch call through reading the body, including any preflight. This was one serial pass from one network with a mix of alternate sizes and primary images. It measures image requests only. A real fallback might add time waiting for the first attempt to fail.

**Why seven matters.** The earlier estimate happened to predict the same total for a different reason. Only four of the seven pictures blocked in publisher context made it into the books, one chart and three New Yorker images. All three remaining cartoons were in the raw capture and downloadable by the Worker, but the shortened chapter did not request them. The other three matches were Cloudflare blog images readable on the publisher origin but missing from the inline transfer. Its two tiny inline placeholders remained unmatched. The Julia forum gained an avatar, while its reference picture still did not match. WordPress gained ten images where master had none. All five books lost their image omission notices. Those notices only cover pictures the extractor selected.

**Scope and controls.** We selected all five books in the 21-page trial that reported image omissions. We made fresh headless Chromium captures on the live publishers with the local Dala bundle's bookmarklet and receiver. We built balanced EPUBs twice from each capture using the same engine and the same successful direct responses. The second pass supplied relay bytes only for failed image requests. We checked three additional cartoon URLs separately and did not inject them into the chapter. We excluded an HTML forum link. The comparison used the original saved master popup books. The other 16 rows were carried forward, so the 21-page figure is an extrapolation, not a simultaneous rerun. No article text passed through the Worker.

### Resources and safeguards

**Created and deleted one Worker, `dala-image-relay-test`, on the existing workers.dev subdomain.** The CLI deployed one version with previews, observability and Logpush off, no bindings and automatic provisioning disabled. The CLI deleted it after measurement. Two subsequent list calls returned zero matching Workers. No custom domain, DNS change, storage, paid feature or other account resource was created. The local deployment directory, per-image credentials and raw captures were removed. Only the local EPUB evidence, diffs and anonymous timings remain.

* A trusted local harness checked each URL against an image attribute in the fresh capture and reviewed the public HTTPS hosts and paths. The Worker had a fixed list and no caller-supplied destination. Each request required a random per-image capability in a header. The Worker held only its digest, exact URL and a deadline ten minutes after collection. The source list was specific to this experiment.
* CORS allowed only the Dala GitHub Pages origin and localhost. Requests required POST. The isolate accepted at most 40 attempts per minute and tracked used capabilities in memory. The Worker followed no redirects, forwarded no user headers, requested no storage and had no application logging. It accepted JPEG, PNG, GIF, WebP and AVIF only after MIME and signature checks and capped both declared and streamed bodies at 10 MiB. Local tests rejected unapproved origins, invalid and reused credentials, redirects, HTML, mislabeled data, excessive size and requests over the limit.
* The test relied on a trusted list builder. A public browser could forge a capture. CORS cannot authenticate clients, and isolate-local counters and replay checks reset on restart or in another location. Image signatures do not guarantee safe decoding. Even anonymous requests reveal the requested images to the relay and the host. A public service would need stronger abuse controls, privacy review and hard cost limits as outlined below.

## Original bookmarklet-only results

* **Text.** 20 of 21 attempts produced a book. Those pairs retained 92.0% of master word occurrences, with 97.6% median retention. Including the unsuccessful page as zero gives 90.5%. Nine pages reached the 98% text threshold. Five finished pairs passed the combined text, picture and navigation checks. The other 15 finished pairs and the failed download were rated worse. None was rated better.
* **Pictures.** Of 144 reference assets, the publisher could read **127 (88.2%)**. Ten were local to the page including two inline placeholders. 117 were cross-origin with readable responses. Seven cross-origin pictures could not be read. Ten were absent. The books actually matched **104 (72.2%)**. Counting the 129 images in the new books without matching identities would overstate retention.
* **Pre-experiment estimate.** The seven blocked assets are one chart on Simon Willison’s blog and six images at The New Yorker. Even if all seven could be fetched anonymously and kept in the right place, a relay alone could raise final matches only to **111/144 (77.1%)**, a gain of 4.9 percentage points. It could raise page-level availability to 134/144 (93.1%). Both are optimistic ceilings. Only three image omissions were reported in the shortened New Yorker chapter. If those three and the chart were recovered, that would be 108/144 (75%). The later trial above also tested receiving-origin failures.
* **Bigger opportunity.** 23 readable assets did not match in the final books. They comprise one Guardian image, five Cloudflare assets, nine Substack images, six Wikipedia assets, one forum image and a second rendition of the same Aeon photo. These are different problems. Cloudflare blocks the loader, so the page can read its own images but the inline handoff sends only HTML. Two Cloudflare assets are tiny placeholders. The Substack selection drops engagement photos. The page survey associated five Wikipedia SVG names with PNG previews. Subsequent inspection found HTML in those five master files. A missing file match need not mean a missing illustration. Wikipedia also accounts for 81/144 assets, so this is a corpus estimate, not a prediction for unrelated sites.

## Original handoff and content losses

The external script ran on 12 pages. Eleven delivered through the window. Dan Luu (04) set same-origin opener isolation. Automatic transfer failed there, but saving the new local `.dala` file in the article tab and selecting **Open file** in Dala worked, retaining 99.8% of words. This is a manual recovery. A capture file can contain page data and should be kept private.

Publisher CSP blocked capture.js on nine pages. The inline document fallback delivered eight books, on Cloudflare (08), both Substacks (09–10), both Wikipedias (12–13) and all three HN threads (14, 15, 23). Smithsonian (21) blocked the script and isolated its window. No page reached the queue within 90 seconds. A separate headless visit returned HTTP 403 and a challenge. The file fallback requires the full loader. Copying the challenge, embedding it in a fragment or saving it would not recover the article. No clipboard or fragment fallback was used. No other final handoff timed out. Earlier network errors and master job timeouts were retried.

The owner's HN link (23) retained 90.1% because the comments dominate. The Article chapter reports the missing linked story. Its three pictures do not occur on the discussion page. Thread 14 also lost its article. Capture the opened article separately or use the extension. Smithsonian accounts for the other seven absent images. The New Yorker (20) gave only 16.9% word retention. WordPress (22) saved much more surrounding text and still missed reference words. NASA (03) included extra navigation and saved images where master had unavailability notices. The score measures reference vocabulary, not prose quality.

## Changes in the first trial

The full capture waits up to 2.5 seconds for a quiet interval in DOM mutations and completed resource loads. It samples the page height once, scrolls through at most 12 stops, restores the reading position and then opens the receiver. This bounds the scroll phase, not image downloads. The extractor reads lazy attributes, responsive sources, picture elements, noscript fallbacks and backgrounds. It preserves contributor images and Wikipedia sections. On the Julia forum, scrolling initially displaced the question. Keeping numbered posts while the site recycles rows restored the opening question and raised retention from 57.4% to 97.4%. Its 720-word book includes replies missing from the 155-word reference.

## Original trial method

We ran the 20 core pages plus the owner's Hacker News link in fresh headless Chromium profiles. IDs follow the [full file comparison](parity-files.md). The separate Medium and Reddit reachability probes and YouTube extra are outside these 21. Each pair used default options. The reference is the actual EPUB saved by master's unpacked Chrome popup and loopback Python server at a975bc4. Another profile loaded the live publisher page and executed the installed bookmark code in that document. The test clicked Download EPUB in Dala after receipt. It simulated the bookmark action by evaluating its JavaScript, so it tests the publisher's external-script and fetch policy once the bookmark starts. It cannot establish that a particular mobile browser will start a bookmark.

Only Dala's own Pages files were served from the local build under their usual HTTPS address. Publisher responses and policies were left in place. Trials started together, with independent network responses. The harness retried groups after network changes, conversion timeouts and improvements to loader observation. The original paired downloads for Ars and NASA were retained. A separate visit verified their script load events after an observer missed them. A duplicate Ars image survey stalled on incomplete network activity, so the harness now reads bodies only after request completion. The site code came from f9d05a1 and 8c38257, built just before those commits. 1b74ba8 added preservation of the starting URL and virtualized forum posts for the reruns. No translation, user profile, relay or public deployment was used.

**Words.** Count each occurrence in the reference chapters up to its frequency in the new book, ignoring case and order. For example, two copies of a word in master and one in Dala score one. This includes headings, notices and comments. Long discussions can mask a missing article. The weighted percentage gives long books more influence. The median gives each completed pair equal weight. Side-by-side diffs show omissions and extra material.

**Pictures.** Each master image file counts once, including duplicate renditions, avatars and placeholders. Match it to observed page images and alternatives using exact bytes, distinctive file names, proxy and thumbnail identities, or a conservative visual comparison. The per-picture page records the method. After fixing escaped punctuation, years and Wikimedia thumbnail variants, we rechecked seven URLs on 12 and eight on 13 in fresh live publisher contexts. Those entries carry recheck timestamps. The two EPUB pairs stayed unchanged. Matching is approximate. An absent result means no identifiable source in the rendered inventory, including observed image loads. A similarly named file can be a different crop. Browser automation could inspect network bodies for matching only. Neither the bookmarklet nor the book builder received privileged bytes.

Same means publisher-origin, including directly embedded images where identified. CORS means the publisher context could read a nonempty image response from another origin. Blocked means no tested cross-origin variant returned readable image bytes. This includes fetch restrictions and failed responses. Readability uses observed image fetches and ordinary page-context probes for untested candidates. On a page that refuses capture.js these probes estimate what inline code could read. The compact inline fallback sends the document alone. Dala's own origin may have different access. The final EPUB matcher independently checks which reference pictures survived extraction, transfer, optimization and packaging.

## If an optional relay is needed later

1. Ask before sending any addresses. Show which publishers and how many images are involved. Keep the normal path local. Use only failed article image URLs in a fresh capture. Never upload page HTML, cookies, authorization headers or the user's reading history.
2. Require a server-verified Turnstile challenge, per-client and global rate limits and strict spending limits. Bind a short-lived job to a small, single-use list of exact image URLs. Reject arbitrary subsequent URLs. A client can fabricate a capture, so a submitted list cannot by itself prove provenance.
3. Allow anonymous HTTPS image requests to approved public image hosts only. Enforce public destinations at connection time and after redirects, including IPv6. Reject credentials, private addresses, local services, alternate ports and signed or sensitive query strings. Disable redirects where possible. Do not pass through headers or return HTML. Limit bytes, pixels, time, redirects and concurrency. Decode and re-encode allowed raster formats in isolation.
4. Return images only to the requesting job. Avoid durable storage, cross-user caching and URL logs. Provide a kill switch. Risks include internal network access, turning the service into an open proxy, tracking, leaking private links, bandwidth bills and malicious files. Respect publisher restrictions. An image service cannot retrieve an article, solve an access challenge or restore a missing chapter.

## Repeat the original survey locally

With the project's Python browser dependencies, system Chromium and web dependencies installed, run these from the checkout. The script writes only the local bookmarklet evidence and its Markdown summary. Use `--rows 17 23` for selected pairs, `--recheck --rows 12 13` to revisit unresolved image candidates, or `--report-only` to rebuild the indexes offline.

```sh
npm --prefix web run build
.venv/bin/python scripts/bookmarklet_live.py
```
