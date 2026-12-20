# Browser engine EPUB parity

## Paired downloads from public pages

On December 20, 2026, we fetched 20 live articles and threads, then made an EPUB from each with both the Python server and the unpacked Chromium extension. We also compared one archived Reddit thread. Live Reddit returned a block page and HTTP 403 for JSON. Row 16 uses the [recorded PRAW API response](https://github.com/praw-dev/praw/blob/22f647ded1f49d77d4a09f653a6cfe437b6368e3/tests/integration/cassettes/TestSubmission.test_comments.json) for the linked permalink. It tests extraction and packaging only.

Both engines started from the same saved HTML. The Python side used `/convert`, with the image budget set to 10 MB. Playwright replayed each snapshot at its original URL with publisher scripts and external styles disabled. The page marker and content script handed the DOM to the extension. We clicked **Download EPUB** in its queue and validated the downloaded ZIP. No local conversion server was used by the extension. For Reddit we returned the saved JSON to the extension's API request and supplied it directly to Python. Other secondary requests, including images and discussion APIs, could vary between engines. The extension harness cached their responses between runs. The [separate image checks](images.md) also tested rendered styles and the bookmarklet.

Coverage measures the share of the Python EPUB’s four-word sequences present in the extension EPUB. Precision measures the reverse. Repeated sequences count up to the number present in both books. The comparison normalizes Unicode and case and excludes generated navigation, source metadata and omission notices. Image counts are nonempty image assets in the manifest, so multiple versions of one photo can count separately. The Python EPUB is an automated reference. The public pages have no manual annotations.

| URL | Python words | Extension words | Coverage | Precision | Images Python / extension |
| --- | ---: | ---: | ---: | ---: | ---: |
| [01 news](https://www.theguardian.com/science/2022/jul/11/nasa-james-webb-telescope-ancient-galaxy-images) | 917 | 873 | 91.2% | 95.9% | 3 / 2 |
| [02 news](https://arstechnica.com/science/2022/07/the-other-firsts-the-rest-of-the-first-five-webb-telescope-images/) | 877 | 863 | 86.8% | 88.3% | 8 / 7 |
| [03 news](https://science.nasa.gov/asset/webb/webbs-first-deep-field-unveiled-nircam-image/) | 1380 | 1403 | 99.1% | 97.5% | 7 / 10 |
| [04 blog](https://danluu.com/navigate-url/) | 399 | 1928 | 97.5% | 20.1% | 0 / 0 |
| [05 blog](https://simonwillison.net/2024/Dec/31/llms-in-2024/) | 7058 | 7252 | 99.0% | 96.4% | 1 / 4 |
| [06 blog](https://jvns.ca/blog/2024/09/12/reasons-i--still--love-fish/) | 2434 | 2434 | 100.0% | 100.0% | 3 / 3 |
| [07 blog](https://jakearchibald.com/2021/cors/) | 4659 | 4664 | 99.4% | 99.3% | 1 / 0 |
| [08 blog](https://blog.cloudflare.com/how-we-scaled-nginx-and-saved-the-world-54-years-every-day/) | 1766 | 1727 | 97.6% | 99.8% | 5 / 2 |
| [09 Substack](https://www.astralcodexten.com/p/book-review-contest-2024-winners) | 1236 | 1231 | 99.4% | 99.8% | 1 / 0 |
| [10 Substack](https://www.experimental-history.com/p/the-experimental-history-experiment) | 1954 | 1842 | 93.5% | 99.2% | 11 / 10 |
| [11 Medium](https://rasimsen.medium.com/svg-support-in-email-9e1297fa5a13) | 1707 | 1686 | 98.6% | 99.8% | 2 / 2 |
| [12 Wikipedia](https://en.wikipedia.org/wiki/History_of_the_book) | 11157 | 10482 | 92.7% | 98.7% | 10 / 20 |
| [13 Wikipedia](https://en.wikipedia.org/wiki/Apollo_11) | 24685 | 21935 | 88.2% | 99.3% | 40 / 38 |
| [14 HN thread](https://news.ycombinator.com/item?id=8863) | 4949 | 5251 | 97.9% | 92.2% | 0 / 18 |
| [15 HN thread](https://news.ycombinator.com/item?id=36160198) | 10981 | 10982 | 98.8% | 98.8% | 0 / 0 |
| [16 Reddit thread](https://www.reddit.com/r/redditdev/comments/2gmzqe/praw_https_enabled_praw_testing_needed/) | 182 | 182 | 100.0% | 100.0% | 0 / 0 |
| [17 forum thread](https://discourse.julialang.org/t/simple-approachable-example-highlighting-the-usage-of-a-stiff-ode-solver-in-diffeq/102741) | 50 | 803 | 93.6% | 5.5% | 1 / 7 |
| [18 long-form magazine](https://www.quantamagazine.org/the-year-in-math-20241216/) | 1477 | 1523 | 99.5% | 96.4% | 1 / 5 |
| [19 long-form magazine](https://aeon.co/essays/why-language-might-be-the-optimal-self-regulating-system) | 3187 | 3172 | 99.0% | 99.4% | 2 / 1 |
| [20 long-form magazine](https://www.newyorker.com/magazine/2015/07/20/the-really-big-one) | 6428 | 6352 | 98.5% | 99.7% | 6 / 4 |
| [21 long-form magazine](https://www.smithsonianmag.com/smithsonian-institution/laptops-powered-american-revolution-180958253/) | 1593 | 1517 | 95.0% | 99.8% | 7 / 6 |

### Findings and changes

Across the 20 live captures, mean coverage was **96.3%** and median coverage was **98.2%**. Fourteen scored at least 95%. The archived Reddit thread scored 100% and is excluded from those aggregates.

- **Ars Technica, 02.** Readability selected only the last column. The extension now keeps both sections, the introduction and all seven editorial images. Coverage rose from 44.4% to 86.8%. Python also included the author portrait, biography and some header and credit text.
- **Discourse, 17.** The extension originally saved only the heading. It now recognizes the post containers and preserves all nine posts, raising coverage from 21.3% to 93.6%. The Python reference selected a linked preview and contained only 50 words after normalization. That explains the low precision. On Dan Luu’s blog, 04, the captured HTML also supports the longer browser result. Python stopped after 399 words.
- **Wikipedia, 12 and 13.** Most unmatched sequences on Apollo 11 were near the end, including navigation tables and category links. The browser engine omits much of this material. Some Wikimedia image requests returned HTTP 429. Responsive fallbacks increased the number of embedded assets on Apollo 11 from 17 to 38. Two placements still failed there and five on History of books. Counts reflect the cached responses in this run.
- **Media differences.** On Cloudflare, 08, the extension retained both editorial images. Python also embedded placeholders and a portrait. On Aeon, 19, the extension saved the visible cover once. Python packaged two variants. On the older Hacker News thread, 14, the original link now leads to the Dropbox landing page. Its current product artwork accounts for many extra assets. Differences in links, page furniture and responses mean higher image counts do not necessarily indicate better extraction.

### Reproduce the real-page comparison

Install the checkout dependencies with `uv sync --locked` and `npm ci --prefix web`. In one terminal run `uv run dala-server --port 8801 --no-open`. In a second terminal at the repository root run the following commands.

```sh
./package_extensions.sh
uv run python web/real/collect.py --phase fetch
uv run python web/real/collect.py --phase convert
uv run python web/real/extension.py
uv run python web/real/compare.py
```

The scripts use a disposable Chromium profile and cache inputs, responses and EPUBs under `/tmp/dala-browser-scratch/round`. Use the same fresh `--root` directory for all four Python commands to repeat from scratch. Existing outputs are reused, so choose a different `--output` for the extension and pass that filename to the comparison with `--book` to measure a change. Public pages and API availability can change. No publisher snapshots or generated books are committed.

## Offline driver fixtures

The browser engine recovered all 425 normalized body tokens, all seven non-source outgoing links, the single embedded image, and all seven titles from the recorded Python EPUBs. The TypeScript EPUBs matched six of seven creators.

| Fixture | Body tokens retained | Links retained | Embedded images | Spine entries, TS / Python | TOC entries, TS / Python |
| --- | ---: | ---: | ---: | ---: | ---: |
| Forum | 37/37 | 1/1 | 0/0 | 1/1 | 1/3 |
| Generic | 119/119 | 1/1 | 1/1 | 1/1 | 1/1 |
| Hacker News | 47/47 | 1/1 | 0/0 | 1/2 | 1/2 |
| Reddit | 23/23 | 0/0 | 0/0 | 1/2 | 1/2 |
| Substack | 92/92 | 1/1 | 0/0 | 1/2 | 1/2 |
| WordPress | 79/79 | 1/1 | 0/0 | 1/2 | 1/2 |
| YouTube | 28/28 | 2/2 | 0/0 | 1/1 | 1/1 |
| Total | 425/425 | 7/7 | 1/1 | 7/11 | 7/13 |

The browser writer puts each page in one spine entry. Hacker News, Reddit, Substack, and WordPress discussion sections appear inline. Python gives each discussion its own chapter and includes comment navigation controls. Thread replies retain their nesting in the browser output. The forum keeps both page headings and post anchors in its chapter, while the Python EPUB also lists both page headings in its TOC. Python uses “Forum” as the book creator for the forum fixture. The browser EPUB omits the creator and displays the authors in the individual posts. The TypeScript writer defaults the language to `und`. Python assigns `en` for these fixtures.

Run `cd web && node --experimental-strip-types parity.test.ts` to compare EPUB output. The test opens each generated EPUB and compares package metadata, spine and navigation, image manifest entries, text, and links against the stored Python EPUB contents. Its token counts preserve repeated words and exclude chapter titles, source and byline labels, and thread navigation controls. Its link counts exclude the source URL and internal anchors, and its TOC counts include nested entries. The test checks that the image is embedded and its media type matches the reference. The seven fixtures exercise one representative workflow per driver. The wider comparison of generic extraction is recorded separately in [comparison.md](comparison.md).
