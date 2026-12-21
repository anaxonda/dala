# Should the browser engine merge?

**Hold the merge.** Both browser paths now clear the median word threshold. Neither preserves every article, picture and chapter label. Keep master’s Python server and CLI available. The [21-page comparison](parity-paired.md) supersedes the older default bookmarklet and standalone extension results for these URLs only.

[Open the finished EPUBs and chapter diffs locally](../parity-out/paired/index.html) · [Trace all 23 original picture misses](bookmarklet-feasibility.md) · [Original 33 groups](parity-files.md) · [Popup checklist](parity-features.md) · [Shell API](bundle-api.md)

## PDF input and printing

[Five finished PDF comparisons](parity-pdf.md) cover 65 source pages. Both engines made five EPUBs. The text-only comparison excludes illustrations. Layout, notes and equation fidelity still need review. [PDF printing](pdf-output.md) includes clickable contents, chapter breaks, running headers and page totals. Native PDF outline bookmarks remain server-only.

## Smithsonian and three regression checks · 21 December 2026 UTC

| Path | Books | Same / better / worse | Median words on paired books | Words across all references | Pictures across all references |
| --- | ---: | ---: | ---: | ---: | ---: |
| Master popup and Python | 21 | reference | — | 98,183 | 146 |
| Bookmarklet | 20 | 12 / 2 / 7 | 99.1% | 96.2% | 124/146 |
| Standalone extension | 20 | 16 / 2 / 3 | 99.6% | 97.4% | 134/146 |

**Decision.** The extension still failed to save one article that master saved. Two more rows differ because master stored HTML under image filenames. The bookmarklet also has four cross-origin losses. Keep the merge on hold for the owner.

**Latest four rows.** On 08e2a87, Smithsonian (21) still required a human check. The extension polled the original tab for up to 20 seconds. The bookmarklet recognized the check before attempting to load the hosted script. Both showed “Open the page, wait for the check to finish, then add it again.” Neither saved a verification page as an article. Master still saved the full chapter. The elapsed times were 28.0 seconds for the extension, 5.9 seconds for the bookmarklet and 13.0 seconds for master, including navigation and startup. A separate 21-second observation found HTTP 403 and no article paragraphs throughout.

Both browser paths graded **same** on the three controls. NASA (03) retained 99.9% of reference words and 7/7 pictures, Julia Evans (06) 100% and 3/3, and the engineering blog (08) 98.4% and 5/5. The first two ran on f82e519. We repeated 08 and 21 on 08e2a87. [08’s first attempt](../parity-out/paired/08/first-attempt.json) timed out during bookmarklet navigation. [21’s first attempt](../parity-out/paired/21/first-attempt.json) ended before the full wait because a temporary query parameter disappeared between the click and tab lookup. The final build handles that change while retaining ordinary query parameters.

**Scope.** The other seventeen rows retain their earlier downloads, including 02, 10, 17, 19 and 22 on 02b76ed and 12 and 13 on 787f251. Each row started the master a975bc4 popup with Python, standalone popup with an unreachable server and live publisher bookmarklet together in headless Chromium. Only Dala’s Pages assets used local files. [Previous index](../parity-out/paired-before-smithsonian/index.html) · [Current index](../parity-out/paired/index.html). This run covers defaults only. The historical CLI, paste, options and translation trials remain separate.

Smithsonian counts as zero. Across completed pairs the extension retains 99.0% of master words and 134/139 pictures. The bookmarklet retains 97.8% and 124/139. Sixteen extension and fifteen bookmarklet books clear 98% word retention. Word counts ignore order. The live reference inventory changed from 150 files to 146, so subtracting the two aggregate image counts would misstate the fixes.

### Reading review and file checks

The automatic check alone gives the extension 14 same and 7 worse, the bookmarklet 10 same and 11 worse. The reviewed counts above allow **same** when only repeated credits, captions, controls or timestamps differ. **Better** requires additional readable material without losing editorial content. Reviews apply only to the exact master and candidate SHA-256 values in [the review record](../scripts/paired_reviews.json). A different download is graded automatically. The chapter diffs retain the automatic findings.

* **02 Ars and 10 Experimental History · same.** Both Ars books preserve the article, all eight pictures, publication time, author and job title. The remaining 96.9% score reflects repeated names, display controls, subscriber prompts and comment counts. Experimental History scores 96.1%. All eleven master pictures match. Its gallery caption appears once instead of nine times and the browser playback warning is absent.
* **17 Discourse and 22 WordPress · better.** Julia’s 155-word preview becomes the question and eight replies including solver code and the final ROBER discussion. The TOC label changes and two vote counters drop out. Both keep the lead image. The bookmarklet warns about an additional missing picture. WordPress retains the post and replaces a chapter of 64 anonymous labels and arrows with named comments. Master has ten gallery errors and zero pictures. The extension has eleven pictures and the bookmarklet one.
* **08 Cloudflare and 19 Aeon · same.** Both paths match 5/5 and 2/2 respectively. Cloudflare’s two recovered files are hidden 8×8 and 1×1 placeholders. Aeon’s second photo is a cover rendition. These are inventory fixes, with no extra visible illustrations in the prose.
* **12 History of the book and 13 Apollo 11 · worse by file check.** Both paths matched 26/27 and 52/54 against the previous reference. Against the new master they match 24/27 and 52/54. These five unmatched files are **not real picture losses**. Master packaged Wikipedia File:*.svg description pages as images. All five begin with an HTML doctype, which the report now checks directly in the archive. Both candidates use linked PNG previews for the book output chart, Commons and portal icons, and Apollo’s Commons and Wikisource icons. We verified the image tags in both books. We did not embed HTML as SVG. All four coordinate links now carry the map button. Removing editor metadata brought a rendered Apollo capture from 1.82 million characters to 1.16 million under the existing 1.5 million limit. History of the book scores 97.5% in the extension and 98.1% in the bookmarklet. Apollo scores 98.6% on both.
* **21 Smithsonian · worse.** Master’s package title is “Just a moment...” but its chapter contains the article, 1,588 words and seven pictures. The browser tab and ordinary extension request encountered verification. Both paths now give retry instructions. A controlled tab that reloaded after 4.5 seconds produced the rendered article with the correct title. A check that never cleared preserved the existing queue. Successful manual verification on Smithsonian remains untested.
* **Bookmarklet only.** The chart on 05, six pictures on 20 and the linked articles on HN 14 and 23 remain missing from single-tap books. The extension keeps the ten associated pictures. Adding the article separately can complete the HN group. No second tap was counted here.

## Historical five-path comparison

On December 20 the five paths made **129 actual EPUBs from 165 attempts**. They yielded 126 pairs with both files and 72 comparisons with at least one unavailable download. Among the 126 finished pairs the review rules flag **86 worse, 34 comparable and six better**. The 72 remaining comparisons measure availability only. Each row in the index has six links, one for each combination of an old and new path. A missing download links to its failure report. The 33 groups cover 24 default URLs including the owner's HN link, Medium, Reddit and YouTube, four representative option changes, and five translation runs on one short article. Options were sampled, not crossed with every URL.

The baseline is master a975bc4, using its unpacked Chrome popup with the Python server saving the completed EPUB and a separate CLI run. The new popup uses an unreachable server. Headless Chromium opens it as a tab, supplies the real publisher tab as its current tab and clicks Download Page. The bookmark test executes the live install link on the publisher document. Paste clicks Download on Pages. Each path contacts the live site independently. Starts are staggered by 0.8 seconds in a group. Publisher responses, login state, capture timing and generated dates can differ.

These are rolling results. The initial downloads used de2f2e9. Changed cases were rerun on 98be21f for media and dates, 3208c4c for inaccessible content and bfd90e3 for the donation dialog. The local run records give exact revisions, UTC times, sizes and failures. Run the complete matrix again against a single candidate before approval. None of the acceptance gates can be waived by a pair of failed downloads.

### Core 20, default options

| Browser path | Reference | Finished pairs out of 20 | Median word retention in pairs | Unmatched reference pictures across pairs |
| --- | --- | ---: | ---: | ---: |
| Extension | Master popup | 19 | 98.71% | 36 |
| Extension | Master CLI | 18 | 99.30% | 30 |
| Bookmarklet | Master popup | 18 | 97.61% | 44 |
| Bookmarklet | Master CLI | 17 | 98.66% | 45 |
| Paste | Master popup | 7 | 98.47% | 22 |
| Paste | Master CLI | 7 | 98.76% | 22 |

Word retention counts baseline word occurrences found anywhere in the finished chapters, including headers. A high score can hide extra text, duplication or reordering. Use the highlighted chapter views for those. The matched-file denominator matters most for paste. Image comparison pairs exact bytes and then visually similar rasters. A crop can count as missing. Extra pictures never cancel a missing one. The index’s “same” verdict covers comparable reading content. Unique IDs, timestamps, ZIP paths, inline versus separate CSS and different internal filenames still appear in the diff. These are neutral if targets resolve. Creator, source, language, byline, title and publication date differences remain a failed metadata gate. No byte parity claim for the TS engine.

### Reading findings and remaining work

| Cases | Judgment and explanation |
| --- | --- |
| 01–03 news | Mixed. The Guardian retains three images but loses some wording. The CLI failed there. Ars retains seven of eight pictures and about 91% of the words. The missing portrait and end matter need editorial review. On NASA, balanced PNG compression cut the extension file from over 8 MB to 441,567 bytes and the bookmarklet to 490,953 against 517,377 in the popup. All seven master pictures matched. |
| 04–08 blogs | Dan Luu’s full title and opening beat the truncated CLI. Publisher isolation prevents the bookmark transfer, but paste works. Simon Willison’s bookmark picture differs. The extension keeps the baseline illustration and adds four. The Jake Archibald social image and several Cloudflare assets still differ. Check figures separately from social cards before adding them back. Julia Evans retains three images. |
| 09–10 Substack | Worse image agreement. One page drops avatars and a preview, the other retains ten of eleven images. Review article images separately from comment avatars. |
| 11, 16, 24 | Medium’s CLI got the article. The popup saved a challenge. Reddit failed on both references. YouTube’s two Python files contain the transcript. The extension now rejects a challenge, empty discussion or player controls with specific advice. The bookmark hand-offs timed out and paste could not read these pages. A clear failure still misses the YouTube and Medium content. Verify again with a loaded transcript and reachable threads. |
| 12–13 Wikipedia | Worse. History of books has 22 images against the popup’s 27. Apollo 11 has 40 against 54 with 15 unmatched. Retention is about 94% and 88%. Menu and reference text account for some differences. Review skipped figures and end sections before accepting the rest. |
| 14–15, 23 HN | The extension gets more media on 14. All three paths preserve 15. On [the owner’s link](../parity-out/23-default/master-extension.html) the extension keeps Article, nested HN Comments, three pictures and 99.98% of popup words. The CLI omits the HN suffix from the title. [Paste](../parity-out/23-default/master-paste.html) and the bookmark on HN keep comments with an explicit linked-article notice, about 89% of words and no article images. Open the publisher page and use the bookmark there, or use the extension. |
| 17 forum, 22 WordPress | More discussion but different navigation and media. The forum grows from 155 popup words to 1,247 in the extension and 792 by bookmark, with Thread and Page entries. WordPress rises from 412 to over 2,700 words. Some comment text differs, and the bookmark captures one image against eleven in the extension. A higher word count alone cannot establish parity. |
| 18–21 magazines | Quanta adds pictures but misses the original preview. Aeon and The New Yorker each lose a baseline image in the extension. The New Yorker bookmark retains only 16.7% and no images, consistent with a partial rendered article. Smithsonian’s popup title is a challenge string but the chapter is complete. No new path got it. Retry after the publisher displays the full story. |
| 06 and 23 options | No-images removes all three pictures. Grayscale converts all three PNGs that remained in color on master. Paste cannot fetch that blog. Comments-only on the owner’s HN link works on all five paths. Without comments, the extension retains the article. Both site paths produce a 54-word explanation when the article is blocked. This remains worse than master. |
| 25–29 OpenRouter | Rows 25 and 27 required strict parameter support and master got HTTP 404. Row 26 got both master books and paste, but the two capture paths failed. Standard routing with the same price ceilings produced five real English/Spanish books on gpt-6-luna in both 28 and 29. The first run included a long donation dialog. After the fix the extension’s article begins after 372 characters instead of 8,021 and the bookmarklet’s after 304 instead of 7,906. The article and Spanish translation are present in all five files. Master keeps the Geography logo SVG and language navigation that the final browser files omit. Wording varies. |

OpenRouter billed $0.010001 in reported usage for the file runs. Counting every unreported attempt at its full reservation and adding the earlier translation test keeps the estimate under $0.085. The runner limits price and output tokens, omits identifying provider headers on the master requests and keeps a persistent ledger. No calls to the free Google Translate endpoint were made.

The latest suite passed 478 Python tests. The Pages build passed type checking and 69 web tests. The final bundle passed recorded EPUB and print checks in both headless Chromium contexts and passed the portable shell and worker media checks. The [coordination log](coordination.md) records the serving commit and SHA-256 digests.

## Earlier replay evidence

The following sections describe the earlier controlled comparison, including the four-word metric. Use it for diagnosing extraction and checking existing Python behavior. The live finished files above take priority for the merge.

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
