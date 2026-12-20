# Should the browser engine merge?

**Recommendation on December 20, 2026 — hold the merge.** The Python compatibility checks and the recorded browser cases pass. On 20 live pages the extension retained **97.9%** of Python text at the median and the standalone bookmarklet **97.6%**. Both fall short of the proposed 98% threshold. The largest practical loss is illustrations on Wikipedia. The standalone site also cannot always include a linked article even when it can retrieve the discussion.

[Open the sample comparisons](parity-samples/README.md) · [Inspect each live URL](parity-live.md) · [Check the extension feature list](parity-features.md)

## Proposed acceptance criteria

| Gate | Result | Evidence |
| --- | --- | --- |
| Python users keep their existing CLI and server output | Pass on all seven recordings | [14 normalized comparisons](parity-python.md) against master a975bc4, seven each for the CLI and HTTP POST /convert. Compared every uncompressed member including images and CSS with a fixed save time and hash seed. Ignored ZIP encoding and normalized OPF modification time. |
| Existing Python tests pass | Pass | 472 passed. The comparison uses in-process ASGI and recorded captures. Live services, restart behavior and every possible option combination are outside that proof. |
| Both browser paths preserve recorded text, image placements, metadata, spine order and navigation | Pass | [14 real downloads in Chromium](parity-fixtures.md). Each matched 100% of normalized four-word sequences in both directions, all 11 chapters, 13 TOC entries and destinations, seven title/creator/language triples and the one image’s format, dimensions, placement and alt text. |
| Median live text coverage ≥98% on each browser path | Miss | Extension 97.9%, bookmarklet 97.6%. Measured per book before taking the median. |
| No lost article illustrations where Python kept them | Miss | Across the two Wikipedia pages Python embedded 63 assets, the extension 46 and the site 3. Cloudflare lost both editorial images on the standalone path. Extra images in other books do not compensate. |
| Equivalent live chapters, TOC and metadata | Partial | All three paths produced 23 content chapters and 23 TOC entries. On each browser path, titles matched on 19/20, creator strings on 16/20, language tags on 16/20 and exact TOC labels and nesting on 18/20. See the [metadata and chapter differences](parity-live.md#epub-metadata). |

## What was measured

The tests started from the same fetched HTML for each URL. The server used a 10 MB image budget. Chromium replayed the pages at the original URLs with saved security policies, without running publisher scripts or external styles. The installed extension and standalone site downloaded their own EPUBs. Supporting image and API responses can differ. Repeat runs used cached resources, including failures. The metric counts repeated groups of four words, after removing generated source labels, metadata, navigation and omission notices. Precision reverses the comparison. Python is a useful reference but sometimes truncates a page or includes unrelated text.

The 20 live pages include a WordPress replacement for a blocked Medium page. The archived Reddit thread, seven recorded fixtures and the owner’s additional HN link are separate. The earlier [hard image checks](images.md) also exercised computed styles and controlled image failures.

| Source | Live pages | Extension median | Bookmarklet median | Images Python / extension / bookmarklet | Recorded results on both paths |
| --- | ---: | ---: | ---: | ---: | --- |
| General news, blogs and magazines | 12 | 99.0% | 99.0% | 44 / 46 / 44 | Generic 100%, one image on each |
| Substack | 2 | 97.3% | 97.3% | 12 / 10 / 10 | 100%, two chapters |
| Wikipedia | 2 | 90.7% | 90.7% | 63 / 46 / 3 | No separate golden case |
| Hacker News | 2 | 98.4% | 96.0% | 0 / 18 / 0 | 100%, two chapters |
| Forum | 1 | 93.6% | 93.6% | 1 / 7 / 7 | 100%, both page links |
| WordPress | 1 | 72.5% | 72.5% | 0 / 11 / 11 | 100%, two chapters |
| Reddit | 0 | — | — | 0 / 0 / 0 in replay | 100% on golden and archived API thread. Live JSON returned 403. |
| YouTube | 0 | — | — | 0 / 0 / 0 in replay | 100% on the recorded transcript. Live caption availability unverified. |
| Medium | 0 | — | — | 2 / 2 / — previously | Current requests returned 403. [Previous extension result](parity.md) was 98.6%. No standalone result. |
| **Live total** | **20** | **97.9%** | **97.6%** | **120 / 138 / 75** | |

## Differences that matter

Row numbers refer to the [full three-way table](parity-live.md#per-page-results). These judgments describe the observed pages, not all sites running a given platform.

| Rows | Judgment | Reason and action |
| --- | --- | --- |
| 01–03 | Mixed | Restored the Guardian lead, caption and introduction, Ars columns and kicker and NASA byline. All identified editorial images are present. Python includes more surrounding text and an Ars portrait. NASA offers additional image variants. Keep the article focus and review unmatched text before claiming exact parity. |
| 04–07 | Better or neutral | Dan Luu has the actual title and 1,928 words where Python stopped at 399. The browser retains extra screenshots on 05. Row 06 matches. Row 07 drops a social card absent from the article. |
| 08 | Better byline, worse standalone images | Restored the date and Ka-Hing Cheung’s name. The extension keeps the editorial images and discards placeholders and a portrait. The site loses both illustrations when the loader is blocked. Use the extension. |
| 09–10 | Neutral avatars, partial text | The authors’ avatars are absent. A custom-domain fix keeps the section headings and subtitles. Python includes more surrounding text, including audio player instructions. |
| 12–13 | Worse images, mixed text | Navigation and category tables account for much of the text difference. Python’s Apollo creator is a footer label. Wikimedia throttling and a restricted snapshot left images missing. Stop on 429 and repeat with matching permitted responses before approval. A cached miss does not establish permanent unavailability. |
| 14–15 | Mixed | Both paths retain 99.0% and 98.8% of comment-body sequences. The old Dropbox link points at a changed landing page with 18 extra assets in the extension. The site cannot read it. The missing-article notice offers a capture route. |
| 16–17 | Equal recorded Reddit, better forum body, worse forum metadata | Replay matches Reddit. The browser restores all nine Discourse posts where Python picked a 50-word preview. It uses Forum and Thread instead of the preview author and full thread title. Prefer the actual thread author and title in a future revision. |
| 18–21 | Better or neutral | Quanta’s author loses a stray month and the browser saves more artwork. Aeon’s cover is embedded once. All five New Yorker illustrations are present, without the portrait. Smithsonian omits a repeated image and author biography. Regional English tags on 03, 05, 08 and 20 preserve the publisher’s language declaration. |
| 22 | Better discussion, lower agreement | The classic WordPress theme now retains authors, replies, comment bodies and gallery photos. Python’s anonymous placeholders explain much of the low overlap. Review this example by reading the books before treating the numeric score as quality. |

## The owner’s pasted Hacker News link

[HN 50945257](https://news.ycombinator.com/item?id=50945257) is now an extra test case. The extension matched the supplied master book’s heading, byline, source links, chapter order, navigation labels and three images. Four-word coverage was 98.5%. The standalone site received the discussion through Algolia. The publisher did not allow cross-origin reading, so the Article chapter and queue both explain how to open and add the original. The book still has a separate HN Comments chapter. All 94 shared comments match by ID and normalized body. The API response lacked one of master’s 95 comments. All generated thread controls resolve. [Details](parity-hn.md)

The reader uses [plain-book mode from bitextual-epub 091262e](../web/vendor/README.md). It shows sources, authors, saved time and chapter links even when the user supplies a bundle title. It suppresses unknown language codes, hides bilingual layouts for plain books and puts the Dala back button in the toolbar. [Compare the master and browser books in MuPDF and Dala](parity-samples/README.md#owners-hacker-news-link). The readers reflow the same content differently.

## What the published popup can do without Python

The extension keeps master’s Current Page and Queue layout. It uses the Python server when connected and runs the browser engine when offline from the server. Both paths accept titles, individual pages and bundles. The standalone site lets you paste links and download in one step. Choose Add links first to edit or remove pages. Format and PDF page size are beside the title. Other settings are under Options.

| Feature | Limit and reason |
| --- | --- |
| Tabs and signed-in pages | Only an extension can list selected or all tabs and request access to other sites. A website cannot inspect other tabs or read their cookies. Run Add to Dala on an open page to share what you can see. The extension can open a blocked page for verification. The user needs to complete the check. |
| PDF | The browser uses Print → Save as PDF. Dala requests Letter, A4 or a 90 × 120 mm e-reader page. The print dialog controls available sizes and final pagination. |
| Images and video | Compact, balanced, full, grayscale and no images work. Browser access rules can prevent downloading images. Video thumbnails use three predefined YouTube stills when available. They do not sample arbitrary points in a video. |
| Discussions and archives | Comment filters depend on recognizable discussion sections. HN lookup needs a matching URL in Algolia. Archive.org needs an accessible snapshot. Cross-origin rules can block either lookup or the linked article. |
| Feeds and forums | Date filters and newest-first sorting use dated feed entries. Older posts can be absent from the feed. Forum lists and page limits work where Dala can follow accessible same-site page links. |
| Translation and AI summary | All requested layouts, scopes, glossary and cache tools are present. The provider must accept browser requests. The browser adapter lacks Anthropic support. Footnote popups depend on the reader. AI requests use the user’s key. |
| Progress and recovery | The reading queue shows progress and supports cancel, finish available, retry skipped and export without translation. Retry creates a separate book. Closing the tab loses in-flight work because browser jobs have no persistent checkpoints. |

The [control-by-control comparison](parity-features.md) separates restrictions on ordinary websites from limitations of the current implementation.

## Browser limits and verification

The installed bookmark is **1,119 bytes** at the production URL, slightly over the 1 KB aim. It checks for the extension first and otherwise loads capture.js from Dala. That file can change without a bookmark update. Legacy inline bookmarks still work and retain their original logic. The loader keeps a small snapshot fallback, popup retry, origin checks and extension acknowledgement.

**Five of 20 pages blocked the script** under enforced CSP, across three hosts. Cloudflare, both Wikipedia pages and both HN pages still produced books. Two Substack pages reported violations without blocking. These checks exercise publisher policy after bookmark execution starts. A browser that forbids launching the bookmark itself cannot execute its fallback. Native installation and use on a physical iPhone remain untested.

The installed popup retains Current Page and Queue. The site adds pending links on Download and groups less common controls under Options. [Feature checklist](parity-features.md) covers print PDF, images, filters, translation, feeds, cookies and in-tab recovery. The Python workflow still provides durable jobs and wider access. All round 3 provider responses were mocked. The [earlier OpenRouter check](translation-check.md) remains the live translation result.

The Python suite passed 472 tests. Web type checking and 63 tests passed. Chromium, Firefox and WebKit ran desktop and touch layouts. The unpacked Chromium and Firefox extensions downloaded books. Chromium also exercised the popup, progress, cancellation, partial completion, retry, original export and print markup. The operating system’s final PDF dialog and physical mobile memory usage remain unverified.

The [offline benchmark](../web/real/performance.mjs) used seven iterations on a 390-pixel Chromium viewport. Median assembly of a synthetic 6 MiB photo book fell from 5,015 to 514 ms after removing per-character arrays. Saved-HTML media preparation fell from 194 to 50 ms. Live DOM preparation measured 222 ms before and 270 ms after on the shared host. There is no demonstrated live capture speedup. These measurements exclude network time.

**Reconsider the merge** after rerunning Wikipedia with matched image responses, confirming current Medium and Reddit behavior, and either meeting the live gates or explicitly accepting each remaining exception. Keep Python available for users who need the missing behavior.
