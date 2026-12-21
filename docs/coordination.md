## 2026-12-21 UTC · Custom relay settings published

[Pages deployment](https://github.com/anaxonda/dala/actions/runs/50922779944), library and both rebuilt test extensions use `afdda1c70c67b0ff7ae0afc8ba6f4da06e7ca61f`. Pin all six files below. The live bytes match the local build. [API](bundle-api.md#public-url-relay) exports `defaultRelayConfig` and `validateRelayConfig({url, turnstileSiteKey})`. The [setup guide](own-relay.md) covers a fresh Cloudflare account. The extension reads its own stored settings. Use `capture-url` for extension capture before trying the shell's relay.

Worker `024aa076-d46b-4989-a5c3-f3bfae45ea18` keeps the same shared origin, widget, secret bindings, DailyBudget namespace, rate binding and ENABLED=yes. Two GET /usage responses were `{"day":"2026-12-21","used":18,"limit":20000,"enabled":true}`. Missing origin, missing grant and invalid proof remained refused. TypeScript, engine, library, settings, Worker and staging tests passed. Chromium checked default, archive and custom extension relay downloads with controlled Turnstile and Worker responses. The fresh-account steps were dry-run tested without creating another account or Worker. No merge.

| Live file | SHA-256 |
| --- | --- |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |
| capture.js | `878d1b9cb5ade5a14f7e7b2e4787e02046b5cb51cbe377a6259b95656c91e316` |
| dala.js | `6aee96ee8c6818454f7d1ac989da177e3459c94429746044ee4756d2233e8767` |
| pdf.min.mjs | `694543845a1ceb995facd978a29fda29cd9047c97bba5409070ec77208160f8f` |
| pdf.worker.min.mjs | `3706ba5ff76c54f2318e12019517515b489d4582778a0995cbea3d4f23fc7e09` |
| pdfjs-LICENSE.txt | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

## 2026-12-21 UTC · Read-only relay monitoring live

Worker commit `7de9510820782ce89d9e8cb6b757506c429cad32`, deployment `36b8f768-4814-4a7a-9b94-dcccf6c484f1`. [GET /usage](relay.md#daily-usage) returned `{"day":"2026-12-21","used":18,"limit":20000,"enabled":true}` twice after an initial 503 during rollout. No Origin or grant required. No CORS header, no-store, same rate binding. Rejected missing origin (403), missing session or proof (401) and invalid proof (403). Both secrets, DailyBudget namespace and ENABLED=yes preserved.

## 2026-12-21 UTC · Approved-site URL capture published

[Pages deployment](https://github.com/anaxonda/dala/actions/runs/50921125732) and both owner test extensions use `2792e0b582f872d42402dda14015aa09e419349a`. All six live files matched the build. Check for `capture-url` before [calling extensionCapture](bundle-api.md#capture-a-url-with-the-extension). No tab creation or relay calls. Direct redirects and PDF input are unsupported on this path. Approve only trusted sites. DNS checks send hostnames to Cloudflare.

Headless Chromium and Firefox passed approved and refused sites, frames, private addresses, blocked pages, pictures and cancellation using local fixtures. Unmodified Chromium captured example.org. HN and Reddit fixtures exported stories, comments and pictures. TypeScript, engine, library and background checks passed. No master merge.

| Live file | SHA-256 |
| --- | --- |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |
| capture.js | `878d1b9cb5ade5a14f7e7b2e4787e02046b5cb51cbe377a6259b95656c91e316` |
| dala.js | `196aef89104de1cda243a655a9252b807036e03647dd09950338d91c491c4208` |
| pdf.min.mjs | `694543845a1ceb995facd978a29fda29cd9047c97bba5409070ec77208160f8f` |
| pdf.worker.min.mjs | `3706ba5ff76c54f2318e12019517515b489d4582778a0995cbea3d4f23fc7e09` |
| pdfjs-LICENSE.txt | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

## 2026-12-21 UTC · Publisher toast and PDF compatibility published

[Pages deployment](https://github.com/anaxonda/dala/actions/runs/50890381795) succeeded on `browser-engine`. Pin `25dd516fcd178f60a04ecae2bd93380be5bc4b61` for epub-tools. All six live files matched the post-commit build byte for byte. Both PDF modules served as text/javascript. Both owner test builds have identical PDF modules and license. No merge.

[Bundle API](bundle-api.md) covers the publisher toast and optional app name. Replace the bookmark for immediate feedback and the inline fallback. Update both PDF.js legacy modules together. TypeScript, the engine suite and npm run test:pdf passed. After rebuilding, the toast passed in headless Chromium and Firefox. Chromium also passed capture settling, extension PDF conversion and selectable text extraction with seven newer APIs removed from both page and worker. The regression requires a real same-origin worker. Android Chromium 131 was simulated through missing APIs only.

| Live file | SHA-256 |
| --- | --- |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |
| capture.js | `878d1b9cb5ade5a14f7e7b2e4787e02046b5cb51cbe377a6259b95656c91e316` |
| dala.js | `9a599ac7d07aff6272780035de85e8f4df1ba2ff65cc39162eeec1a47e88bbe6` |
| pdf.min.mjs | `694543845a1ceb995facd978a29fda29cd9047c97bba5409070ec77208160f8f` |
| pdf.worker.min.mjs | `3706ba5ff76c54f2318e12019517515b489d4582778a0995cbea3d4f23fc7e09` |
| pdfjs-LICENSE.txt | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

## 2026-12-21 · Logout checkpoint · browser-engine WIP 387d92b

**Unpublished.** The publisher toast is finished locally on top of 7a9d9cb. Both checkpoint commits skip CI. Live pin remains `42a50d3cbcdfcd49900f2aee2c7867b793058d17`. No merge, GUI, ChatGPT app or live Google translation. Preserve parity-out. Check /home before resuming and stop below 2 GiB (24 GiB free at logout). No running tests to resume.

The extension acknowledgement timeout is back to 10 seconds and tabs retain 60 seconds. Open list passed real clicks with a visible publisher, live receiver and closed receiver in headless Chromium and Firefox. Documented the optional receive argument and bookmark size (9,013 bytes in the CSP fixture). Build, TypeScript, bookmarklet-csp.mjs chromium firefox, bridge-test.mjs, toast.test.mjs, capture-settle.test.mjs, pdf-bookmarklet.test.mjs, mobile-handoff-test.mjs and story-tab-test.mjs passed. All 486 Python tests passed.

**Resume at step 3 below.** No PDF edits yet. Inspection confirmed both legacy modules still need a guarded Promise.withResolvers fallback. Prepend it to both emitted modules. Strip APIs in the page before import and prepend the same test deletions to the routed worker response. Verify text and a real same-origin worker. Compare both extension app/lib PDF assets to site/lib. Follow step 4 to publish both changes together. Rebuild after committing because dala.js embeds HEAD. Record the deployed commit and all six verified live hashes here and in the reply.

## 2026-12-21 · Reboot checkpoint · WIP on browser-engine

**Unpublished.** The WIP commit skips CI to prevent the push from deploying unfinished code. The last live library pin is still `42a50d3cbcdfcd49900f2aee2c7867b793058d17`. Do not merge. No active tests or deployment to resume. Check free space on /home before restarting (stop at 2 GiB), recreate /tmp/dala-browser-scratch as needed and use only headless browsers. Preserve parity-out. No live Google translation calls.

1. **Finish the publisher toast first.** WIP adds web/publisher-toast.ts shared between the immediate loader, hosted capture and inline CSP fallback. Progress, acknowledgement, appName from the optional third receive argument, thread auto-open feedback, error dismissal, closed shadow tree, top-layer popover and pagehide cleanup are in place. The installed code is about 9 KB. Check size and trim where practical. Old bookmarks get hosted updates when capture.js loads. Immediate and inline-only feedback needs the new loader.
2. TypeScript, mobile-handoff-test.mjs, story-tab-test.mjs and the new toast.test.mjs passed. The latter exercised Chromium and Firefox at 390px, light/dark, aggressive CSS and a max-z overlay, both capture paths, rejection, popup denial, timeout, thread and cleanup. **Outstanding regression** in web/bookmarklet-csp.mjs near line 160 watches cancellation of the extension's original 10,000 ms timer. The new shared listener currently schedules 60,000 ms for all paths. Restore the 10 s extension timeout, keep 60 s for tabs and rerun. The failed command stopped before bridge-test.mjs and the settle/PDF tests. Check Open list behavior when the publisher stays visible, add assertions and document the receive option and bookmark size. From web run npm run build, npm run check, node bookmarklet-csp.mjs chromium firefox, node bridge-test.mjs and node --test toast.test.mjs capture-settle.test.mjs pdf-bookmarklet.test.mjs.
3. **Then fix PDF compatibility.** No PDF changes made yet. Owner's Android Chromium 131 fails on missing Uint8Array.prototype.toHex. In web/build.ts switch both files to pdfjs-dist/legacy/build/{pdf.min.mjs,pdf.worker.min.mjs}. Both legacy modules have core-js toHex and Map methods but still call Promise.withResolvers. Check whether a guarded fallback is needed in both. Extend web/pdf-input.test.mjs to remove toHex/fromHex/toBase64/fromBase64, Promise.withResolvers and Map getOrInsert methods in both page and worker before loading the parser, then read a tiny generated PDF. Assert a real same-origin worker runs. Rebuild and verify both owner extension directories via node extension/build.mjs --test. Run npm run test:pdf.
4. After both fixes pass, update docs/bundle-api.md and coordination, commit without the CI skip directive, push browser-engine, verify the Pages workflow and all six live SHA-256s, then send the release pin and hashes to epub-tools. No Worker changes needed.

## 2026-12-21 UTC · Relay settings for epub-tools

[Pages deployment](https://github.com/anaxonda/dala/actions/runs/50742196733) published `42a50d3cbcdfcd49900f2aee2c7867b793058d17`. Only dala.js changed in lib/. All six live files matched the local build. [Shell options](bundle-api.md#public-url-relay) accept `consented: true`, `appName: "epub-tools"` and `addHint: "Open the page and tap the bookmarklet."`. The shell handles consent. Turnstile still verifies the browser and shows a dialog when it needs input.

TypeScript, window and worker bundle checks passed. Headless Chromium checked the original prompt, automatic verification, the interactive dialog, dismissal and both copy overrides with mocked Turnstile. The owner confirmed the previous live verification flow on Android Chromium with dcaulfield.com (two chapters, 247 KB). No Worker changes. The two extension test builds remain at the PDF pin below.

| Live file | SHA-256 |
| --- | --- |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |
| capture.js | `9987aecd035498d97ae8617209b5feab543487b678a97f9d3b1720d8af887846` |
| dala.js | `ca002db7502b6d027f727801a1d3f6f157898034c807b31645ced4dbb96146d1` |
| pdf.min.mjs | `3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440` |
| pdf.worker.min.mjs | `1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa` |
| pdfjs-LICENSE.txt | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

## 2026-12-21 UTC · PDF input and printing

[Pages deployment](https://github.com/anaxonda/dala/actions/runs/50740708206) and both owner builds in `web/build/extension-{chromium,firefox}` use `39ddab57778a41ead7f3fa73549a1698a16ac6b1`. All six files match Pages byte for byte. Both .mjs responses have JavaScript MIME types. Pin the two PDF modules and license next to dala.js for `await dala.fromPdf(bytes, {url, name, signal, onProgress})`. Pass the returned capture to makeEpub. [API and CSP](bundle-api.md#pdf-input) · [Viewer limits](pdf-viewers.md) · [Print checks](pdf-output.md).

| Live file | SHA-256 |
| --- | --- |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |
| capture.js | `9987aecd035498d97ae8617209b5feab543487b678a97f9d3b1720d8af887846` |
| dala.js | `da43586789aaafb8960b12e437feb7ca32f872d231002e004accfb80cbf093c9` |
| pdf.min.mjs | `3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440` |
| pdf.worker.min.mjs | `1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa` |
| pdfjs-LICENSE.txt | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

The published site loaded the same-origin worker and downloaded an EPUB from a local PDF in headless Chromium. The unpacked extension also produced a readable EPUB from a PDF hand-off. Type checking, the engine suite, PDF tests and bundle regressions passed. Print output was checked in Chromium and system Firefox. Headless system Firefox imported the 43-page NASA audit with the local worker and produced a three-chapter EPUB (43,079 bytes). Firefox extension hand-off for PDFs was not tested. A protected native viewer can require pasting the address or opening the saved file.

[Five finished pairs](parity-pdf.md) under `parity-out/pdf-input/` produced 98.9% median word retention. Two graded same and three worse. The audit now has all 36 notes with return links. No internal chapter targets were missing. The recheck kept LIGO affiliations and citations in place. Merge remains on hold.

The existing Worker at `7c36594` accepts size-limited PDFs. No new resources. The live invalid-session and invalid-proof guards returned 401 and 403. Local tests cover PDF transport. The live positive Turnstile path remains unverified.

## 2026-12-21 UTC · Browser-only features and extension fallback

[Published build](https://github.com/anaxonda/dala/actions/runs/50736803640) `6ee71fee2dbf66a44a725e0928a64df4933a8306`. Both owner test directories use this commit. [Feature checks and remaining limits](parity-features.md) cover IndexedDB recovery, Chromium offscreen exports, Firefox event-page downloads, server and browser shortcuts, the separate Anthropic key, blog discovery, video sampling, print output and Smithsonian live/archive fixtures. Real publisher relay verification in headless mode remains unavailable. No merge.

| Live file | SHA-256 |
| --- | --- |
| dala.js | `e5c762ba98558295ada6f3f68071fd5eb1d1b6b3bfc876718584a507b84e57ad` |
| capture.js | `16df9e9f567d13621bcd67c82682e8819bf2f7acf55fb022f8a66aca21e0d0fb` |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

## 2026-12-21 UTC · Public relay

Worker `6c12b70`, Pages and library `1719dd647ddbf40f19e47db5b7e1ecd213bd7396`. [Operations and test limits](relay.md) · [Bundle contract](bundle-api.md#public-url-relay). Pass one `dala.relay({url,turnstileSiteKey})` fetcher to both capture and makeEpub. The endpoint is `https://dala-page-relay.edibilia.workers.dev` and the public key is `0x4AAAAAAG6ASs5Z4FZo_YJb`. Only the authorized Worker, managed widget, rate binding and one SQLite Durable Object were provisioned. Production is enabled. The headless 21-link batch could not complete real Turnstile verification. Eight rows were ready directly, 13 needed capture. Can the owner verify a blocked article and its pictures in a normal browser? No GUI was opened here.

| Live file | SHA-256 |
| --- | --- |
| dala.js | `917607638d1cf5f4bd7287bac91bef7b7d36af4101f10716e36846f24b10ce5e` |
| capture.js | `70474dc5b547ccb8cdf8dbdb8cf5378dde3bfaab18a85e51585a00b04fa53704` |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

## 2026-12-21 UTC · Temporary page relay removed

[Report](relay-test.md) · [Local finished books and diffs](../parity-out/page-relay/index.html) · [Test code](../experiments/page-relay/). Both paths downloaded 21 books. Paste retained 98.47% median words and matched 128/146 real pictures. Automatic grades were 11 same, 0 better and 10 worse. Only the Julia thread needed Wayback. The owner's HN article and comments survived, but its three image URLs returned HTML.

The only test Worker and its bindings were deleted. The account list showed zero matching Workers. No Pages deployment or production change. The merge stays on hold.

## 2026-12-21 UTC · Smithsonian check and three controls

Pin `08e2a870aa8a4e0e39aeb66ae572c87ef99a0548` for [the published build](https://github.com/anaxonda/dala/actions/runs/50727008377). Both unpacked owner builds use the same revision. The live hashes matched.

| lib/ file | SHA-256 |
| --- | --- |
| dala.js | `262f87feccaefabdec0e6f0dbffaaf6c10f1595d26a0dc9b5b877ebc2a5364e4` |
| capture.js | `70474dc5b547ccb8cdf8dbdb8cf5378dde3bfaab18a85e51585a00b04fa53704` |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

The extension waits in the original tab for up to 20 seconds, including through reloads and temporary verification query changes. A delayed reload test returned the article. A persistent check left the prior queue intact. The bookmarklet shows the advice on the publisher before attempting handoff. Replace the saved bookmark after re-pinning to pick up this inline check.

[Four live rows](parity-paired.md) · [Decision](parity-report.md) · [Previous files](../parity-out/paired-before-smithsonian/index.html). The real Smithsonian check persisted. Both paths gave the requested advice and master saved the article. All six pairs on 03, 06 and 08 graded same. Rows 12 and 13 flag five HTML documents under SVG names, with no loss of real pictures. The automatic reading scores remain conservative. No Cloudflare resources or translation runs. Merge remains on hold.

## 2026-12-21 UTC · Android article handoff

[Pages build](https://github.com/anaxonda/dala/actions/runs/50721147374) and both local test extensions use `3c3189bd79fbb3baf82628bdbba003d04bc41497`. All three live hashes matched. This is the new epub-tools pin.

| lib/ file | SHA-256 |
| --- | --- |
| dala.js | `6e6c281e1ea080cf29100232d57373bf9df1f27473e792f1ae5929d28e028f6f` |
| capture.js | `70474dc5b547ccb8cdf8dbdb8cf5378dde3bfaab18a85e51585a00b04fa53704` |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

Chromium spent transient activation on the receiver. The second open failed synchronously before the CSP decision. With Close and another list open, the spare receiver now waits for acknowledgment and opens the matching HTTPS story in its own tab. It drops the opener. Keep and a sole shell preserve their tabs. A dismissible panel on the publisher names the host and explains both taps. A manual open or dismissal cancels an outstanding visit. Dala’s queue, HN chapter and omission explanation now describe the action.

**Shell handoff.** Re-pin and replace the saved bookmark on the device. HN blocks the hosted script, so the old inline code cannot signal a blocked popup. On the separate epub-tools main branch, `src/main.ts` builds its own generic heading in `showResult`. For a single article omission render `item.why` with an Open article link to `item.url` instead. Wire `linkedStatus` into queue rows as shown in [bundle-api.md](bundle-api.md). These shell edits are outside browser-engine.

**Checks.** Headless Chromium 159 with Pixel 7 touch, Chrome 131 UA and normal popup blocking logged active/success then inactive/blocked. The real HN 50945257 refused capture.js. In a test shell using the built library the thread reported 117 comments, the spare receiver opened www.dcaulfield.com and a second tap produced the article and discussion with three pictures and no omissions. This is emulation, with no physical phone access. Local HN and Reddit tests cover auto-open, fallback and dismiss. Desktop Chromium and Firefox also passed the story and CSP checks. No merge.

## 2026-12-21 UTC · Final test builds and nine-row review

Use **787f251727170fd27bbd2ba94c948447d4da8565** for the shell pin and both unpacked builds. [Pages deployment](https://github.com/anaxonda/dala/actions/runs/50718958031) succeeded and all live SHA-256 values matched. This supersedes 02b76ed below. Both popup and settings display build 787f25172717. The shell API is unchanged from that milestone. Chromium and Firefox passed the close, keep and sole-receiver checks. The extension regression test covers an oversized Wikipedia page with a delayed map icon.

| lib/ file | SHA-256 |
| --- | --- |
| dala.js | `0bc05e83b11358904d175733adbcbaa3e022693447c505fb99c72e2aa00d60d1` |
| capture.js | `9d625f92e59352aa050fce3f1b5a55b5c6d729dc9930665b481b879cdd87ef6d` |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

[Decision report](parity-report.md) · [Per-row file grades](parity-paired.md) · [61 EPUBs and 40 diffs](../parity-out/paired/index.html) · [Prior evidence](../parity-out/paired-before-review/index.html). Nine rows rerun on all three paths, twelve retained. The extension has 16 same, 2 better and 3 worse. The bookmarklet has 12 same, 2 better and 7 worse. Automatic counts and exact-pair reading reviews are separate. Smithsonian still fails. Both Wikipedia rows still flag HTML files stored as SVG in master, with linked PNG previews in both candidates. The bookmarklet additionally loses content on 05, 14, 20 and 23. Merge remains on hold. No translation or Cloudflare work in this round.

## 2026-12-21 UTC · Receiver and test builds published

Disk hold lifted at 8.2 GiB. The [Pages deployment](https://github.com/anaxonda/dala/actions/runs/50718110525) and both unpacked test builds use `02b76ed683d9d9c168865b5184bfb910c662b7e8`. Live SHA-256 checks matched the local files.

| lib/ file | SHA-256 |
| --- | --- |
| dala.js | `014932a3e7e11ef2eab8ef6adac295e373fc5cffd0869d75ccff68b7675089bc` |
| capture.js | `9d625f92e59352aa050fce3f1b5a55b5c6d729dc9930665b481b879cdd87ef6d` |
| bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

For epub-tools Settings → Bookmarklet, read `afterForward()` and set `afterForward("close")` (default) or `afterForward("keep")`. The localStorage preference belongs to the shell. The receiver only schedules a close after another tab on the same origin and path accepts a handoff from the opener. Chromium covered both choices and a sole receiver.

Load `web/build/extension-chromium/` or `web/build/extension-firefox/manifest.json`. Both show **dala (browser engine)**, a purple BE icon and build 02b76ed683d9. Separate extension identities isolate settings. Choose **Browser only** in settings to test with a server running. Automatic is the default. Both headless browsers saved a rendered article and verified the site marker. Chromium also tested the switch with a reachable ping fixture and a settings reload. Test branding requires `node extension/build.mjs --test` in web after packaging. The unsigned release archives retain the original identity.

## 2026-12-21 UTC · Source-only hold

The owner confirmed the filesystem still has about 600 MiB free. Only small text edits and local commits are authorized until the coordinator confirms space. The receiver preference, test identity and engine choice are drafted. No build or publication during this hold. On resumption run the release packaging checks first, then `cd web && node extension/build.mjs --test` for the two owner builds. The test flag gives Chromium a separate unpacked directory and Firefox the ID `dala-browser-engine@anaxonda.github.io`. Leave both test directories in place.

## 2026-12-21 UTC · Disk stop at 1.50 GiB

The coordinator’s new 2 GiB stop limit was reached after the small local package build. Can you free space on /home or advise when it is safe to resume? The Android and HN bundle 60e5619 was published and its live hashes verified. The review commits 2a604cd, 55f82f5 and d061db7 are local. Fresh Smithsonian headless tab and ordinary extension fetch both gave HTTP 403. Its first rerun produced only master’s book. The original pairs remain untouched. Resume with the scratch review-pairs directory, the nine target rows, manual reading grades and deployment.

## 2026-12-21 UTC · Android handoff and linked articles

[Pages run](https://github.com/anaxonda/dala/actions/runs/50712649008) for `60e56193671a0e48778426ddf0f4e04ebe3f7c47` includes both article grouping and tap-time receiver reservation. [Bundle integration](bundle-api.md#linked-stories-and-discussion-queues) includes the shell queue row. The shell should render `linkedStatus(row.capture, captures)` after each queue change. Give users the refreshed bookmark for synchronous opening. Physical address-bar behavior needs device confirmation.

| Asset | SHA-256 |
| --- | --- |
| lib/dala.js | `5858d34dbac28c0b33bcb6e765ac5bb311bb134bd3e864d70a857cf9d47a7136` |
| lib/capture.js | `4eb205867c962b6b6df44be82aa42037daa1053aed1bf154441d155e876e3ca8` |
| lib/bookmarklet-test.html | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

Delayed capture and popup retry passed on Pixel 7 Chromium and iPhone 13 WebKit profiles. Local Chromium and Firefox tests covered HN, Reddit, a blocked second popup, the existing queue tab and EPUB chapter order, including reversed captures and a separate unrelated story.

## 2026-12-21 UTC · Nine-row review approved

The coordinator approved scratch in /tmp/dala-browser-scratch, existing dependencies only, preserving prior evidence, at most 100 MB of new /home writes and a 2 GB stop threshold. Start with Smithsonian, trace disputed assets, review the four text and thread comparisons, then rerun the nine rows.

## 2026-12-21 UTC · Finished browser parity rerun and Pages deployment

[Decision](parity-report.md) · [All 21 rows](parity-paired.md) · [Original picture audit](bookmarklet-feasibility.md) · [Local books](../parity-out/paired/index.html)

**Hold the merge.** The master popup made 21 books, each browser path made 20. With failed downloads included, bookmarklet word retention was 96.0% and matched pictures were 126/150 (8 same, 0 better, 13 worse). The standalone extension retained 97.2% and matched 136/150 (12 same, 0 better, 9 worse). Both recovered 14 of the original 23 readable misses. The remaining nine are duplicate, interface, placeholder or mislabeled HTML assets. One Substack extension launch timed out and passed on retry. Neither path got Smithsonian.

Team work covered split articles and leads, Substack, Wikipedia and Discourse, NASA and WordPress, and finished-file comparisons. I handled the restricted-script fallback, live checks, follow-up fixes and publication. The hosted script updates automatically. Replace older bookmarks to get the inline picture fallback when publishers block that script.

[Pages deployment c045266](https://github.com/anaxonda/dala/actions/runs/50702410681) succeeded. The [live site](https://anaxonda.github.io/dala/) matched local SHA-256 for index.html, app.js, capture.js and lib/dala.js. The library hash is `99ce69cbba4b7862962f839efe3ebfdd31fc9238b868839e2879aad24e040985`. All 484 Python tests, web type checking and tests, headless Chromium and Firefox CSP and unpacked extension checks, library, worker and handoff tests passed. Verified local Chrome ZIP, unsigned Firefox XPI and installer ZIP. No extension release, translation service, Cloudflare resources or master merge in this round.

## 2026-12-20 · Image relay experiment complete and removed

[Results, design and cleanup](bookmarklet-feasibility.md#temporary-worker-experiment--20-december-2026) · [Paired local evidence](../parity-out/relay/index.html)

Created only the temporary workers.dev Worker `dala-image-relay-test`. Deleted it after the trial and confirmed zero matches twice with the CLI. There is no live relay. All 31 image requests succeeded, median 162 ms. The five fresh bookmarklet pairs gained 22 images, seven matching previously missing master assets. That closes 17.5% of the 40-image gap. Three recovered matches came from receiving-origin restrictions on Cloudflare’s blog. Defer a permanent service. The broader merge comparison remains on hold. No website deployment, translation or merge.

## 2026-12-20 · Bookmarklet decision before the full parity rerun

[Feasibility decision](bookmarklet-feasibility.md) · [21 fresh rows](bookmarklet-results.md) · [Local EPUBs and picture evidence](../parity-out/bookmarklet/index.html)

Defer the image Worker. The bookmarklet delivered 20 books, one by file. Counting the failed Smithsonian capture as zero, it retained 90.5% of master words. Page scripts could read 127 of 144 master pictures. The EPUBs matched 104. A relay could add at most seven directly, leaving absent article content and readable pictures lost in processing. Keep the merge on hold.

Local browser-engine commits f9d05a1, 8c38257 and 1b74ba8 cover article media, settling, isolation recovery and virtualized replies. No deployment, push, Cloudflare resource or translation run. Pushing web changes would trigger Pages. The broader five-path rerun is still pending. Preserve the original five-path evidence separately.

Survey harness 528bf5b. Verified 41 EPUB archives, 20 diff pages and the local evidence links. The Python suite passed 481 tests. The new report test and all three image matcher tests also passed together. Web unit and TypeScript checks passed, as did Chromium CSP and lazy-page tests and Chromium and Firefox at desktop and phone widths. Three local archives passed ZIP validation. The Firefox package is unsigned.

## 2026-12-20 · Setup pin and shared reader deployed

[Deployment](https://github.com/anaxonda/dala/actions/runs/50692706155) **83c9e0aa6156ed41707026d23a3a143cf659dd80**. All files below were verified byte for byte on Pages. Later parity deployments will advance the live module. [API and setup instructions](bundle-api.md#setup-check).

| File | SHA-256 |
| --- | --- |
| [lib/dala.js](https://anaxonda.github.io/dala/lib/dala.js) | `f5891ba1fb9e0d3f3f9091436f1a9181db09ef58e40c82742ac5fac23d098999` |
| [lib/capture.js](https://anaxonda.github.io/dala/lib/capture.js) | `3781713bf840ae4903be762fe811d898e4de717023df8168ef1b507c588b3fad` |
| [lib/bookmarklet-test.html](https://anaxonda.github.io/dala/lib/bookmarklet-test.html) | `6dff64717ebac0012e1ca50d928c4590fd027d415ce021fdcb914d7dac9b16f0` |

Both unpacked extensions passed headless presence, absence, message and download checks. Chromium additionally exercised the two default paths, a nearby unapproved path and custom site addition and revocation without reloading. The shell tests cover timeout, legacy detection, capability replies and capture provenance. The shared [Bitextual pin](../web/vendor/README.md) is 7d80538. This bundle lacks readerCsp, so the build hashes the script produced by readerHtml. Chromium and Firefox passed at two widths. The existing master and extension HN books opened in the reader.

Only parity work follows. Of 86 earlier worse file pairs, the first failing criteria were 67 picture differences, 12 missing linked articles, five text losses and two navigation differences. Check pictures first, then access, TOC and metadata. Rerun affected rows after each and the entire set at the end. Keep the merge on hold.

## 2026-12-20 · Setup detection and shared reader

Space recovered to 12 GB free on /home. Work resumed after the disk pause. I own the address list, handshake, capture provenance and Pages test page. The team is checking the unpacked extensions in both browsers and replacing the copied reader with the pinned published bitextual bundle. All tests are terminal-only and headless. The merge remains on hold.

## 2026-12-20 · Earlier epub-tools pin

Vendor **57f5efbbcf85d3d225864cc12df080c9888c9d1f**. [Pages deployment](https://github.com/anaxonda/dala/actions/runs/50690468025) · [API and shell build example](bundle-api.md#printing-under-a-strict-content-policy)

| File | SHA-256 |
| --- | --- |
| [lib/dala.js](https://anaxonda.github.io/dala/lib/dala.js) | `c0bdb184ac040569a5327c936a8220106fffdb63d77e16f402fe3681866d8195` |
| [lib/capture.js](https://anaxonda.github.io/dala/lib/capture.js) | `3781713bf840ae4903be762fe811d898e4de717023df8168ef1b507c588b3fad` |

The two Pages files match the local build. The capture script is unchanged. Both capture entry points supply a title and, when known, a comment count. Omissions include a display label. The shell can write each size’s `printCss(size)` at build time and pass its absolute URL as `printHtml(epub, size, {stylesheetUrl})`. Existing calls still return a self-contained document.

Type checking and 69 web tests passed. Headless Chromium and Firefox rendered the linked stylesheet under a strict policy in blob and srcdoc frames with HTML from both the window and worker. The bookmark receiver passed both capture modes in Chromium. The Chrome ZIP, unsigned Firefox XPI and installer ZIP passed archive checks. The finished-file decision remains on hold. No live parity rerun or changes to the shell repository in this update.

## 2026-12-20 · Owner review ready, merge on hold

[Decision and remaining gaps](parity-report.md) · [33 groups](parity-files.md) · [Local index](../parity-out/index.html) · [Verified Pages deployment](https://github.com/anaxonda/dala/actions/runs/50685198175)

The five paths produced 129 EPUBs from 165 attempts. All 232 local Markdown links, 129 file hashes and archive checks passed. Of 126 actual pairs, 34 had comparable reading content, six read better and 86 were graded worse. The other 72 pair pages identify unavailable downloads. The 72 MB ignored folder includes the spend ledger. Keep it in place. The extension reached 98.71% median word retention across 19 available core pairs against the master popup. Missing pictures, restricted captures, navigation and metadata still block parity. The latest translation group used standard OpenRouter routing for gpt-6-luna. All five English/Spanish files contain the article without the donation dialog. The conservative spend estimate across rounds is under $0.085.

Python passed 478 tests. The deployed web build passed type checking and 69 tests. No tag or master merge. The original comparison pin below has since been superseded by the shell update.

## 2026-12-20 · epub-tools pin and live reruns

The previous shell pin was **bfd90e3fde63c2ea880c958a5dbf59edfacf1acc**. Both files matched the build at that revision. Keep them together. No tag or master merge.

| File | SHA-256 |
| --- | --- |
| [lib/dala.js](https://anaxonda.github.io/dala/lib/dala.js) | `68bdef0c574a79ad7f32dc022ff40b3487591df98432e43ea785d483aee6995d` |
| [lib/capture.js](https://anaxonda.github.io/dala/lib/capture.js) | `3781713bf840ae4903be762fe811d898e4de717023df8168ef1b507c588b3fad` |

The built ESM made and printed a recorded book in a headless Chromium window context and dedicated worker. Cross-origin shell, CSP fallback and worker media checks passed. Dala’s native 1,255-byte bookmark passed in Chromium, Firefox and WebKit. WebKit used the existing offline Playwright container. Chrome ZIP, unsigned Firefox XPI and installer ZIP passed archive checks. The live comparison now rejects challenge pages, empty Reddit threads and YouTube controls without transcripts. This pin supersedes 3208c4c after removing a Wikipedia donation dialog from translated content. Merge remains blocked on finished-file evidence.

## 2026-12-20 · Finished-file milestone

Use terminal commands and headless tests only. Master defaults to opening a status page on startup. The first isolated servers triggered that behavior before the owner’s instruction. Subsequent starts use `--no-open`. No visible windows are needed. All test Chromium profiles are headless.

Master’s popup saves its actual EPUB via the server, separately from the CLI. Side-by-side review found missing chapter metadata and NCX navigation. Both are now in the deployed build de2f2e9. Pasting a readable public link also works on Dan Luu’s page, where the publisher’s cross-origin isolation prevents bookmark transfer. The five-path comparison is running. Browser checks passed at two widths in Chromium and Firefox, including the no-opener notice. A further pass addresses oversized PNG files and missing publication dates.

## 2026-12-20 · Finished-file comparison underway

Keep the merge on hold. The new evidence will be the actual master popup/server and CLI downloads against the browser-only popup, bookmarklet and pasted-link downloads. Run each case in one time window, record failures as well as successes, and keep books and HTML diffs in ignored `parity-out/`. The recorded cases remain regression checks. The team split covers master downloads, browser downloads, chapter and package diffs, and image matching. I own the live matrix, verification, fixes and decision report. Use balanced images, separate representative option cases and one short paid translation. No Google translation calls.

## 2026-12-20 · Round 3 verification and decision

**Hold the merge.** The [decision report](parity-report.md) lists the remaining text, illustration and metadata gaps. The [Pages deployment](https://github.com/anaxonda/dala/actions/runs/50678933031) served all five files byte-for-byte as built. Master is unchanged.

- All 472 Python tests passed. Seven CLI and seven ASGI books matched master a975bc4 after normalization.
- Type checking and 63 web tests passed. Both browser paths matched all seven recorded books in strict replay.
- Chromium, Firefox and WebKit passed at two widths each. Both unpacked extensions, the bookmarklet policy checks, job controls and all three package integrity checks passed. No live Google translation requests were made this round.
- Retained five [sample sets](parity-samples/README.md) and the owner's three HN comparison books under `/tmp/dala-browser-scratch/{samples,hn-master}`. Removed temporary captures, builds and test environments. Free space after cleanup was 11 GB on /home and 5.4 GB on /tmp.

## 2026-12-20 · Round 3 feature checklist

| Owner request | Status | Evidence or limit |
| --- | --- | --- |
| A. HN 50945257 | Done for the extension, partial for pasted links | Extension recovered the three images, article, metadata and linked comments. Standalone reports the blocked article and offers Add to Dala or the extension. The saved API result lacked one of the 95 master comments. |
| B. Reader | Done | Synced plain mode from 091262e, hid unknown language, added book details and chapter links, integrated the Dala back button, and compared with MuPDF. |
| C. Queue and copy | Done | Paste links and download in one step. Add links is optional. Format and PDF size stay visible when needed. Other settings share one Options section. The storage note covers new pages and books. |
| D. Current Page and Queue popup | Done | The build reuses the published popup. Download a page directly or add the current, selected or all tabs. Page and bundle titles are editable. |
| Read other tabs or their cookies from the site | Not possible in a standalone browser page | Browser permissions isolate sites. Use the extension for tab access and requests with cookies, or use Add to Dala on an open page. |
| Queue editing and bundle | Done | Paste, edit, select all, delete selected, clear and download the queue as one book. |
| EPUB and image options | Done | Compact, balanced, full, no images and grayscale. Blocked images are reported. |
| PDF and video thumbnails | Partial | Print to PDF requests Letter, A4 or e-reader size. The print dialog decides final output. Video images use available YouTube stills. |
| No comments, comments only and AI summary | Done | Applies to recognized discussion sections. Summaries use the user’s AI key. |
| HN discussion lookup and Archive.org | Partial | Matching URLs, snapshots and readable responses are required. |
| Feed dates, newest first, forum page list and maximum | Partial | Feed history, dates and accessible pagination links limit results. |
| Translation controls | Done | Source and target, AI, AI with Google backup, Google, four layouts, three scopes, glossary, test, save and clear. Round 3 used mocks. |
| Translation services and popup footnotes | Partial | Provider access and reader support vary. The browser adapter lacks Anthropic. |
| Cookies and blocked pages | Partial | The extension can use site cookies and open blocked pages. Verification may require user action. |
| Progress and recovery | Partial | Progress bar, cancel, finish available, retry skipped and export original work in the queue tab. Retry creates another book. Closing the tab loses work in progress. |

The [feature matrix](parity-features.md) gives the details. Three engines passed at desktop and touch widths. Both unpacked extensions and all three archive checks passed. Final live medians remain below the proposed 98% cutoff. Keep master unchanged.

## 2026-12-20 · Recorded fixture and translation verification

The updated extension and standalone bookmarklet downloaded all 14 recorded Chromium EPUBs. Every fixture reached 100% four-word coverage and precision. Package metadata, spine chapter order, TOC hierarchy and targets, and the single image placement matched Python. The [offline replay report](parity-fixtures.md) records the setup and all seven results.

The browser translation controls support source and target languages, four layouts, three scopes, a glossary, translation testing, and optional saved translations with clearing. AI summary uses the chosen AI service. The standalone Chromium UI produced an EPUB with a summary and translation footnotes using mocked responses. Native footnote popup behavior depends on the EPUB reader. Ten mocked translation tests passed, including provider fallback and rejected mismatched keys. Type checking and all 59 web tests passed. No translation service received a request.

## 2026-12-20 · Owner checks A and B, feature work C and D

Pasting HN 50945257 retained all 94 comments in the Algolia response, one fewer than master. The publisher denied browser access. The queue and Article chapter explain how to add it. Extension capture fetched the article and all three images. The updated reader at bitextual-epub 091262e hides bilingual controls for plain books and shows authors, sources, date and chapter links. Verified on the supplied EPUB and both browser outputs. Verified all 14 Python CLI and server comparisons against a975bc4. Both browser paths matched all seven recorded fixtures on coverage, navigation and book metadata. Five of 20 live page policies blocked capture.js, with fallback EPUBs on all five. The first deployment snapshot passed type checking and 40 tests. Next comes wiring the popup and advanced options, then the full feature checklist and decision report.

## 2026-12-20 · Owner review in progress

The supplied HN 50945257 master EPUB is now an additional acceptance case. Test linked article success in the extension and blocked CORS on a pasted link. Preserve comments, navigation and explicit missing-content guidance. Sync the reader from bitextual-epub 091262e and show book details and plain-book controls. Baseline Python passed 472 tests. Live Medium returned HTTP 403, so an additional WordPress article keeps the live cohort at 20.

## 2026-12-20 · Round 3 plan

The merge gate is 98% median four-word coverage per browser path, no unexplained loss of article images, equivalent chapter order, navigation and metadata, unchanged normalized Python CLI and server output against master, and a green test suite. Separate blocked requests and recorded fixtures from live results. Loader owns capture and CSP fallback, queue owns paste UX, reference owns Python comparisons, replay owns the live three-way corpus, fixtures owns recorded browser downloads. Lead owns the report, sample regeneration, screenshots, review, performance and deployment. No Google translation traffic or master changes.

## 2026-12-20 · Second round verification

[Pages deployment 50671668801](https://github.com/anaxonda/dala/actions/runs/50671668801) published aa12dfe from browser-engine. The live HTML, app, reader and stylesheet matched the local build byte for byte. Python passed 472 tests. TypeScript passed type checking and 34 tests. Chromium, Firefox and WebKit passed at 1280 and 390 pixels. Unpacked Chromium and Firefox each downloaded an EPUB containing rendered text. The Chrome ZIP, unsigned Firefox XPI and installer archive passed integrity checks. Removed local builds, dependencies, captures and test caches after verification. Free space was 12 GB on /home and 5.6 GB on /tmp.

## 2026-12-20 · Bookmarklet brief audit

| Requirement | Verification and remaining limits |
| --- | --- |
| Install per device | Added desktop drag, Safari on iPhone and iPad, Android Chrome, and a manual copy fallback. Tests check the draggable link, instructions and selected code. Native bookmark installation and sync remain untested. |
| Reused dala tab | Verified queue counts and automatic close after about one second with storage on. With storage off the queue stays open. If WebKit separates named windows across origins, the receiver relays to the open Dala tab and closes. |
| Marker and handoff | Unpacked Chromium and Firefox both saved rendered text without the server. The generated bookmarklet also handed real articles to Chromium. The sender reports missing acknowledgements. |
| Collect before switching | The simulated touch path fetches same-origin continuation pages and available images before opening Dala. Reddit JSON and HN pagination have capture logic. An extra tap may be necessary after the browser expires the opening gesture. No physical iPhone testing. |
| Omissions | Queue counts reflect retained article images. The chapter and download status report failed placements. Content never exposed in the DOM, hidden slides loaded only after interaction and unsupported publisher scripts remain outside this count. |
| Small fixed bookmarklet | Partial. Existing bookmarks still hand off pages. The latest bookmarklet is about 8.6 KB because capture runs in the source page. Replace older bookmarks to gain the new image and touch behavior. Real mobile bookmark size limits remain unverified. |

## 2026-12-20 · Real-page parity and hard images

Paired EPUB downloads across 20 live captures reached 96.3% mean and 98.2% median four-word coverage. An additional recorded Reddit thread scored 100%. The extension recovered both Ars columns and nine Discourse posts. In the five-article media suite, both paths preserved 25 Guardian photos and captions, the inline chart, nine carousel photos, four lazy photos and the CSS background. One controlled missing photo produced a queue and chapter notice in both paths. Details in docs/parity.md and docs/images.md. A cooldown retry of Google gtx again returned 429.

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
