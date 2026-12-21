# Paste through a temporary page relay · 21 December 2026 UTC

**Both paths made 21 of 21 books.** Relayed paste retained a median **98.47%** of master's words per book and **98.71%** overall (97,705 of 98,985 occurrences). The automatic comparison scored **11 same, 0 better, 10 worse**. The relay made live paste viable on this set. It did not establish file parity. Keep the merge on hold.

**Cleanup confirmed.** The only resource created was `dala-page-relay-test` on the existing workers.dev subdomain. The second deployment updated that same script. Deleting it removed its rate binding, test secret and configuration. A fresh `cf workers list` returned zero matching scripts and the one pre-existing unrelated Worker. No routes, DNS changes, custom domains, widgets, persistent storage or paid services were added. The [experiment](../experiments/page-relay/) stays outside the site build.

## What the files show

[Open the 21 local comparisons](../parity-out/page-relay/index.html). Each row links to both EPUBs, chapter and image diffs and timings. The 25.6 MB evidence folder is gitignored. The table below is tracked.

- Paste contained **177** picture assets and matched **128 of 151** master entries (84.8%). Five unmatched Wikipedia entries were HTML documents named SVG. Excluding them gives **128 of 146** real pictures (87.7%). Extra assets in other books cannot replace missing illustrations.
- The remaining 18 unmatched pictures comprise the Guardian's Biden photo, nine reader avatars on the two Substack sites, four small Apollo 11 icons, Smithsonian's author portrait and the three images from the owner's HN link. On row 23 both article and comments survived. All three image requests followed redirects and returned HTTP 200 with HTML. The book correctly reported three omissions. A successful relay status alone cannot establish image success.
- **Wayback supplied only row 17**, the Julia Discourse page from 2025-12-07 19:24:36 UTC. Its eight subsequent requests were live. The snapshot includes replies, yielding 816 words against master's 155-word opening. The automatic grade penalizes the changed TOC. Row 22 also deserves a look. WordPress paste has 2,745 words and 11 pictures against 412 words and image placeholders in master. The missing placeholder text lowers retention.
- Smithsonian came directly from the live site with the article title. Master included the article under “Just a moment...”. Ars kept all eight images and grew from 882 to 946 words, while losing 3.3% of master word occurrences. New Yorker retained 99.7% and all six pictures.
- HN row 15 required just the direct thread API. The other two HN threads used that API plus relay calls for linked content.

## Latency and sizing

Median paste time was **7.57 s**, p95 **20.12 s** and maximum **20.47 s**. The final 21 rows used **198 Worker calls** (197 live responses and one snapshot), **820 outbound fetches** and **3 direct API calls**. Calls per article averaged **9.43**, with median 7, p95 28 and maximum 51 for Apollo 11. The maximum outbound fetches per invocation was 13. Percentiles use nearest rank.

At the [Workers Free request limit](https://developers.cloudflare.com/workers/platform/limits/) of 100,000 daily requests, that mix would use the request budget in about **10,600 books** if nothing else used it. At 51 calls each it would support about 1,960. This is request arithmetic only. CPU time, rate limits, traffic bursts, extra verification and retries could reduce capacity. The lab used 224 permits including 24 for superseded rows and two smoke checks.

## What ran

The [headless harness](../experiments/page-relay/measure.py) started the published popup and Python server from master `a975bc4` alongside the Dala paste form built from `08e2a87`, on each live URL with default options. Chromium served local Dala assets at the Pages origin. Paste used no extension, bookmarklet or Python conversion. A test adapter sent external page and picture fetches through the live Worker. HN's public JSON APIs stayed direct because the relay rejects JSON. The adapter restored the final article URL before extraction. No production site changed.

The [comparison](../experiments/page-relay/report.py) opens the downloaded ZIPs, checks their integrity and runs the existing file comparison. Words count case-folded occurrences shared with master divided by master occurrences across all chapters. Added words do not raise retention above 100%. Order and placement need a look at the chapter diffs. Pictures count matched assets separately from all pictures in the paste file. The automatic grade keeps the existing 98% word threshold and checks for missing images, linked articles, chapter count and TOC differences. Same means comparable under these checks, without requiring identical bytes. No manual overrides.

Seconds cover the paste UI through download and validation or failure, excluding the wait for master. Calls count browser requests to the Worker. Fetches count outbound subrequests reported by the Worker, including verification, DNS, redirects and archive lookups. Direct counts separate HN API calls. Source counts individual responses, including pictures.


The initial relay at `2936efc` rejected NASA's public 192.0.66.x addresses. Revision `8bbbea3` narrowed the overly broad reserved-range test and NASA passed. The [first attempts](../parity-out/page-relay/first/03/run.json) are kept under `first/` for rows 03, 20, 22 and 23. Chromium reported profile write failures on 20 and 22. Those pairs ran again in a fresh profile. Row 23 ran again with response types recorded to diagnose the picture loss. Both attempts omitted the same three images. The table counts only the final pair per URL.

| Finished files | Words | Matched / master | Paste pics | Seconds | Calls | Fetches | Direct | Source | Automatic verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [01 theguardian.com](../parity-out/page-relay/01/diff.html) | 97.2% | 3/4 | 3 | 7.57 | 4 | 16 | 0 | 4 live | Worse · 1 unmatched image |
| [02 arstechnica.com](../parity-out/page-relay/02/diff.html) | 96.7% | 8/8 | 8 | 10.09 | 9 | 36 | 0 | 9 live | Worse · 96.7% of word occurrences retained |
| [03 science.nasa.gov](../parity-out/page-relay/03/diff.html) | 100.0% | 7/7 | 7 | 18.32 | 8 | 32 | 0 | 8 live | Same · Comparable text, TOC and illustrations |
| [04 danluu.com](../parity-out/page-relay/04/diff.html) | 99.8% | 0/0 | 0 | 3.02 | 1 | 4 | 0 | 1 live | Same · Comparable text, TOC and illustrations |
| [05 simonwillison.net](../parity-out/page-relay/05/diff.html) | 99.4% | 1/1 | 4 | 5.07 | 5 | 20 | 0 | 5 live | Same · Comparable text, TOC and illustrations |
| [06 jvns.ca](../parity-out/page-relay/06/diff.html) | 100.0% | 3/3 | 3 | 5.13 | 4 | 16 | 0 | 4 live | Same · Comparable text, TOC and illustrations |
| [07 jakearchibald.com](../parity-out/page-relay/07/diff.html) | 99.7% | 1/1 | 1 | 3.70 | 2 | 8 | 0 | 2 live | Same · Comparable text, TOC and illustrations |
| [08 blog.cloudflare.com](../parity-out/page-relay/08/diff.html) | 98.4% | 5/5 | 5 | 4.38 | 4 | 16 | 0 | 4 live | Same · Comparable text, TOC and illustrations |
| [09 astralcodexten.com](../parity-out/page-relay/09/diff.html) | 96.5% | 1/6 | 1 | 2.58 | 2 | 8 | 0 | 2 live | Worse · 5 unmatched images |
| [10 experimental-history.com](../parity-out/page-relay/10/diff.html) | 95.9% | 11/15 | 11 | 5.08 | 12 | 48 | 0 | 12 live | Worse · 4 unmatched images |
| [12 en.wikipedia.org](../parity-out/page-relay/12/diff.html) | 97.5% | 24/27 | 27 | 13.11 | 28 | 115 | 0 | 28 live | Worse · 3 unmatched images (3 HTML files labeled SVG in master) |
| [13 en.wikipedia.org](../parity-out/page-relay/13/diff.html) | 97.9% | 48/54 | 50 | 19.62 | 51 | 204 | 0 | 51 live | Worse · 6 unmatched images (2 HTML files labeled SVG in master) |
| [14 news.ycombinator.com](../parity-out/page-relay/14/diff.html) | 99.5% | 0/0 | 18 | 20.12 | 19 | 85 | 1 | 19 live | Same · Comparable text, TOC and illustrations |
| [15 news.ycombinator.com](../parity-out/page-relay/15/diff.html) | 100.0% | 0/0 | 0 | 3.70 | 0 | 0 | 1 | — | Same · Comparable text, TOC and illustrations |
| [17 discourse.julialang.org](../parity-out/page-relay/17/diff.html) | 98.1% | 1/1 | 8 | 20.47 | 9 | 43 | 0 | 1 wayback 20251207192436, 8 live | Worse · TOC labels or hierarchy differ |
| [18 quantamagazine.org](../parity-out/page-relay/18/diff.html) | 98.5% | 1/1 | 6 | 10.45 | 7 | 28 | 0 | 7 live | Same · Comparable text, TOC and illustrations |
| [19 aeon.co](../parity-out/page-relay/19/diff.html) | 100.0% | 2/2 | 2 | 3.95 | 3 | 12 | 0 | 3 live | Same · Comparable text, TOC and illustrations |
| [20 newyorker.com](../parity-out/page-relay/20/diff.html) | 99.7% | 6/6 | 6 | 8.71 | 7 | 28 | 0 | 7 live | Same · Comparable text, TOC and illustrations |
| [21 smithsonianmag.com](../parity-out/page-relay/21/diff.html) | 95.8% | 6/7 | 6 | 7.84 | 7 | 28 | 0 | 7 live | Worse · 1 unmatched image |
| [22 wordpress.com](../parity-out/page-relay/22/diff.html) | 79.9% | 0/0 | 11 | 9.91 | 12 | 48 | 0 | 12 live | Worse · 79.9% of word occurrences retained |
| [23 news.ycombinator.com](../parity-out/page-relay/23/diff.html) | 100.0% | 0/3 | 0 | 7.27 | 4 | 25 | 1 | 4 live | Worse · 3 unmatched images |

## Safeguards and limits

The [Worker](../experiments/page-relay/worker.mjs) accepts GET from `https://anaxonda.github.io` only. It fetches anonymous HTTP or HTTPS on the scheme's default port with a generic user agent. It rejects literal IPs, credentials, non-public or missing DNS answers and local names. Every redirect repeats URL and A/AAAA checks, with five redirects total. Only HTML, XHTML and images pass, capped while reading at 5 MB for markup and 10 MB for images. No cookies pass either way. Responses use no-store, attachment, sandbox and nosniff. Request logging, observability and Logpush were disabled in the script configuration.

A 403, 429 or recognized verification page triggers a Wayback availability lookup for the source. A successful lookup must give an available HTTP 200 snapshot with a 14-digit timestamp. The relay requests that timestamp's raw `id_` URL on web.archive.org, applies the same content checks and returns the timestamp in `X-Relay-Source`. A failed lookup or replay does not count as an archived page. Local tests exercise all three triggers.

The rate binding allows 180 requests per minute per client IP [within a Cloudflare location](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). The single local issuer caps signed, URL-specific permits at 600 per UTC day across test runs. Each expires after 60 seconds. An isolate rejects repeated serial numbers. Every authorized fetch calls Siteverify using [Cloudflare's always-pass test credentials](https://developers.cloudflare.com/turnstile/troubleshooting/testing/). Only test mode skips the real hostname check.

This setup is suitable for a short controlled trial. The daily cap limits permits issued. It cannot enforce an account-wide invocation ceiling. Replay across isolates during a permit's lifetime is possible. A public version needs shared atomic quota enforcement, real verification, a trusted issuer and controls for bandwidth abuse. CORS alone cannot authenticate callers. The DNS check cannot pin the address used by the upstream fetch. Public operation would also require protection against DNS rebinding, safe handling of untrusted markup, disclosure of URL sharing with intermediaries and visible snapshot dates for stale content.
