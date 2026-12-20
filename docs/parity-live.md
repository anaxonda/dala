# Live EPUB parity

On December 20, 2026, we saved 20 public HTML snapshots and replayed them through Python’s `/convert`, the unpacked Chromium extension, and the standalone site bookmarklet. Row 22 replaces the original row 11. The original Medium article and five alternatives on Medium-hosted publications returned HTTP 403. The previous run’s Medium result remains in [the two-way comparison](parity.md). Reddit row 16 replays the same [recorded PRAW API response](https://github.com/praw-dev/praw/blob/22f647ded1f49d77d4a09f653a6cfe437b6368e3/tests/integration/cassettes/TestSubmission.test_comments.json). It is excluded from the live totals. YouTube is covered by the offline fixtures.

The Python requests used a 10 MB image budget. Chromium received the HTML at the publisher URL with saved enforcing and report-only CSP headers and the document’s own CSP meta tags. External publisher scripts and styles were disabled. The site received its local build at the production origin, and Chromium fetched its external capture script subject to the publisher’s CSP. The test invoked the installed bookmarklet’s JavaScript directly to simulate launching it from the bookmarks bar. It does not test browser bookmark installation, sync, or mobile browser chrome. The extension used the page marker and content-script handoff without the Python server. We downloaded and validated EPUBs from the two browser queues. Secondary image and API requests can yield different responses for the three clients. The browser replays preserved resource CORS headers and cached responses by request URL and origin.

Five of the 20 live pages enforced a policy that blocked the loader. Those pages were Cloudflare, both Wikipedia pages and both Hacker News pages. The fallback produced an EPUB for each. Two Substack pages logged report-only violations and allowed the loader. `requested` means Chromium made the capture-script request. Rows changed by capture, extraction, or writer fixes were replayed after those fixes. The omission count is for placements, while the EPUB image count is for nonempty manifest assets. Coverage and precision are four-word sequence recall and precision relative to the automated Python reference. Higher values indicate closer agreement with Python’s text. Chapter counts exclude the EPUB navigation document, and TOC counts include nested entries.

## Per-page results

| Page | Words (Python/extension/bookmarklet) | Coverage / precision (extension) | Coverage / precision (bookmarklet) | Images (Python/extension/bookmarklet) | Chapters (Python/extension/bookmarklet) | TOC entries (Python/extension/bookmarklet) | Loader |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| [01 news](https://www.theguardian.com/science/2022/jul/11/nasa-james-webb-telescope-ancient-galaxy-images) | 917 / 938 / 938 | 94.7% / 92.6% | 94.7% / 92.6% | 3 / 3 / 3 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [02 news](https://arstechnica.com/science/2022/07/the-other-firsts-the-rest-of-the-first-five-webb-telescope-images/) | 877 / 870 / 870 | 88.0% / 88.7% | 88.0% / 88.7% | 8 / 7 / 7 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [03 news](https://science.nasa.gov/asset/webb/webbs-first-deep-field-unveiled-nircam-image/) | 1380 / 1403 / 1403 | 99.1% / 97.5% | 99.1% / 97.5% | 7 / 10 / 10 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [04 blog](https://danluu.com/navigate-url/) | 399 / 1928 / 1928 | 97.5% / 20.1% | 97.5% / 20.1% | 0 / 0 / 0 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [05 blog](https://simonwillison.net/2024/Dec/31/llms-in-2024/) | 7058 / 7252 / 7252 | 99.0% / 96.4% | 99.0% / 96.4% | 1 / 4 / 4 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [06 blog](https://jvns.ca/blog/2024/09/12/reasons-i--still--love-fish/) | 2434 / 2434 / 2434 | 100.0% / 100.0% | 100.0% / 100.0% | 3 / 3 / 3 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [07 blog](https://jakearchibald.com/2021/cors/) | 4659 / 4664 / 4664 | 99.4% / 99.3% | 99.4% / 99.3% | 1 / 0 / 0 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [08 blog](https://blog.cloudflare.com/how-we-scaled-nginx-and-saved-the-world-54-years-every-day/) | 1766 / 1736 / 1756 | 98.0% / 99.7% | 97.8% / 98.3% | 5 / 2 / 0 | 1 / 1 / 1 | 1 / 1 / 1 | blocked by CSP |
| [09 Substack](https://www.astralcodexten.com/p/book-review-contest-2024-winners) | 1236 / 1231 / 1231 | 99.4% / 99.8% | 99.4% / 99.8% | 1 / 0 / 0 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [10 Substack](https://www.experimental-history.com/p/the-experimental-history-experiment) | 1954 / 1874 / 1874 | 95.3% / 99.4% | 95.3% / 99.4% | 11 / 10 / 10 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [12 Wikipedia](https://en.wikipedia.org/wiki/History_of_the_book) | 11131 / 10485 / 10485 | 92.9% / 98.6% | 92.9% / 98.6% | 13 / 6 / 3 | 1 / 1 / 1 | 1 / 1 / 1 | blocked by CSP |
| [13 Wikipedia](https://en.wikipedia.org/wiki/Apollo_11) | 24645 / 21935 / 22097 | 88.4% / 99.4% | 88.4% / 98.6% | 50 / 40 / 0 | 1 / 1 / 1 | 1 / 1 / 1 | blocked by CSP |
| [14 HN thread](https://news.ycombinator.com/item?id=8863) | 4949 / 5249 / 4685 | 97.9% / 92.3% | 93.1% / 98.4% | 0 / 18 / 0 | 2 / 2 / 2 | 2 / 2 / 2 | blocked by CSP |
| [15 HN thread](https://news.ycombinator.com/item?id=36160198) | 10981 / 10981 / 10981 | 98.8% / 98.8% | 98.8% / 98.8% | 0 / 0 / 0 | 2 / 2 / 2 | 2 / 2 / 2 | blocked by CSP |
| [16 Reddit thread](https://www.reddit.com/r/redditdev/comments/2gmzqe/praw_https_enabled_praw_testing_needed/) | 182 / 182 / 182 | 100.0% / 100.0% | 100.0% / 100.0% | 0 / 0 / 0 | 2 / 2 / 2 | 2 / 2 / 2 | requested |
| [17 forum thread](https://discourse.julialang.org/t/simple-approachable-example-highlighting-the-usage-of-a-stiff-ode-solver-in-diffeq/102741) | 50 / 803 / 803 | 93.6% / 5.5% | 93.6% / 5.5% | 1 / 7 / 7 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [18 long-form magazine](https://www.quantamagazine.org/the-year-in-math-20241216/) | 1477 / 1523 / 1523 | 99.5% / 96.4% | 99.5% / 96.4% | 1 / 5 / 5 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [19 long-form magazine](https://aeon.co/essays/why-language-might-be-the-optimal-self-regulating-system) | 3187 / 3172 / 3172 | 99.0% / 99.4% | 99.0% / 99.4% | 2 / 1 / 1 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [20 long-form magazine](https://www.newyorker.com/magazine/2015/07/20/the-really-big-one) | 6428 / 6388 / 6388 | 99.1% / 99.7% | 99.1% / 99.7% | 6 / 5 / 5 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [21 long-form magazine](https://www.smithsonianmag.com/smithsonian-institution/laptops-powered-american-revolution-180958253/) | 1593 / 1517 / 1517 | 95.0% / 99.8% | 95.0% / 99.8% | 7 / 6 / 6 | 1 / 1 / 1 | 1 / 1 / 1 | requested |
| [22 WordPress](https://wordpress.com/blog/2012/07/12/around-the-carousel-again/) | 403 / 2811 / 2811 | 72.5% / 10.3% | 72.5% / 10.3% | 0 / 11 / 11 | 2 / 2 / 2 | 2 / 2 / 2 | requested |

Extension median live text coverage is 97.9% (20 pairs).

Bookmarklet median live text coverage is 97.6% (20 pairs).

### EPUB metadata

| Row | python | extension | bookmarklet |
| --- | --- | --- | --- |
| 01 | First images from Nasa’s James Webb space telescope reveal ancient galaxies / Oliver Milman; Ian Sample / en | First images from Nasa’s James Webb space telescope reveal ancient galaxies / Oliver Milman; Ian Sample / en | First images from Nasa’s James Webb space telescope reveal ancient galaxies / Oliver Milman; Ian Sample / en |
| 02 | And then there were five: NASA releases the rest of Webb’s first images / John Timmer / en | And then there were five: NASA releases the rest of Webb’s first images / John Timmer / en | And then there were five: NASA releases the rest of Webb’s first images / John Timmer / en |
| 03 | Webb's First Deep Field Unveiled (NIRCam Image) - NASA Science / Marty McCoy / en | Webb's First Deep Field Unveiled (NIRCam Image) - NASA Science / Marty McCoy / en-US | Webb's First Deep Field Unveiled (NIRCam Image) - NASA Science / Marty McCoy / en-US |
| 04 | Untitled Webpage / Webpage / en | What happens when you load a URL? / Webpage / en | What happens when you load a URL? / Webpage / en |
| 05 | Things we learned about LLMs in 2024 / Simon Willison / en | Things we learned about LLMs in 2024 / Simon Willison / en-GB | Things we learned about LLMs in 2024 / Simon Willison / en-GB |
| 06 | Reasons I still love the fish shell / Julia Evans / en | Reasons I still love the fish shell / Julia Evans / en | Reasons I still love the fish shell / Julia Evans / en |
| 07 | How to win at CORS / Webpage / en | How to win at CORS / Webpage / en | How to win at CORS / Webpage / en |
| 08 | How we scaled nginx and saved the world 54 years every day / Webpage / en | How we scaled nginx and saved the world 54 years every day / Ka-Hing Cheung / en-US | How we scaled nginx and saved the world 54 years every day / Ka-Hing Cheung / en-US |
| 09 | Book Review Contest 2024 Winners / Scott Alexander / en | Book Review Contest 2024 Winners / Scott Alexander / en | Book Review Contest 2024 Winners / Scott Alexander / en |
| 10 | The Experimental History experiment / Adam Mastroianni / en | The Experimental History experiment / Adam Mastroianni / en | The Experimental History experiment / Adam Mastroianni / en |
| 12 | History of books - Wikipedia / Webpage / en | History of books - Wikipedia / Webpage / en | History of books - Wikipedia / Webpage / en |
| 13 | Apollo 11 - Wikipedia / Authority control databases / en | Apollo 11 - Wikipedia / Webpage / en | Apollo 11 - Wikipedia / Webpage / en |
| 14 | My YC app: Dropbox - Throw away your USB drive / dhouston / en | My YC app: Dropbox - Throw away your USB drive / dhouston / en | My YC app: Dropbox - Throw away your USB drive / dhouston / en |
| 15 | Ask HN: Who got hired from HN? / coconuthacker42 / en | Ask HN: Who got hired from HN? / coconuthacker42 / en | Ask HN: Who got hired from HN? / coconuthacker42 / en |
| 16 | [PRAW] HTTPS enabled PRAW testing needed / u/bboe / en | [PRAW] HTTPS enabled PRAW testing needed / u/bboe / en | [PRAW] HTTPS enabled PRAW testing needed / u/bboe / en |
| 17 | Simple approachable example highlighting the usage of a stiff ODE solver in DiffEq / Datseris / en | Simple approachable example highlighting the usage of a stiff ODE solver in DiffEq / Forum / en | Simple approachable example highlighting the usage of a stiff ODE solver in DiffEq / Forum / en |
| 18 | The Year in Math \| Quanta Magazine / Jordana Cepelewicz December / en | The Year in Math \| Quanta Magazine / Jordana Cepelewicz / en | The Year in Math \| Quanta Magazine / Jordana Cepelewicz / en |
| 19 | Why language might be the optimal self-regulating system \| Aeon Essays / Lane Greene / en | Why language might be the optimal self-regulating system \| Aeon Essays / Lane Greene / en | Why language might be the optimal self-regulating system \| Aeon Essays / Lane Greene / en |
| 20 | The Earthquake That Will Devastate the Pacific Northwest / Kathryn Schulz / en | The Earthquake That Will Devastate the Pacific Northwest / Kathryn Schulz / en-US | The Earthquake That Will Devastate the Pacific Northwest / Kathryn Schulz / en-US |
| 21 | The Laptops That Powered the American Revolution / Bethanee Bemis / en | The Laptops That Powered the American Revolution / Bethanee Bemis / en | The Laptops That Powered the American Revolution / Bethanee Bemis / en |
| 22 | Around the Carousel Again / Matt / en | Around the Carousel Again / Matt / en | Around the Carousel Again / Matt / en |

### Chapter and TOC differences

- **04 extension spine** — Python ['Untitled Webpage']. Browser ['What happens when you load a URL?'].
- **04 extension toc** — Python [{'depth': 0, 'title': 'Untitled Webpage'}]. Browser [{'depth': 0, 'title': 'What happens when you load a URL?'}].
- **04 bookmarklet spine** — Python ['Untitled Webpage']. Browser ['What happens when you load a URL?'].
- **04 bookmarklet toc** — Python [{'depth': 0, 'title': 'Untitled Webpage'}]. Browser [{'depth': 0, 'title': 'What happens when you load a URL?'}].
- **14 extension spine** — Python ['Less uploading. Less explaining. More doing.', 'Comments']. Browser ['Dropbox: Secure cloud storage, file sharing, and more', 'Comments'].
- **14 bookmarklet spine** — Python ['Less uploading. Less explaining. More doing.', 'Comments']. Browser ['My YC app: Dropbox - Throw away your USB drive', 'Comments'].
- **17 extension toc** — Python [{'depth': 0, 'title': 'Simple approachable example highlighting the usage of a stiff ODE solver in DiffEq'}]. Browser [{'depth': 0, 'title': 'Thread'}].
- **17 bookmarklet toc** — Python [{'depth': 0, 'title': 'Simple approachable example highlighting the usage of a stiff ODE solver in DiffEq'}]. Browser [{'depth': 0, 'title': 'Thread'}].

## Remaining differences

| Row | Interpretation |
| --- | --- |
| 01 | Both browser books now include the published standfirst and all three image placements, including the lead Webb image and caption. |
| 02 | Both browser books contain the article’s kicker, both columns and all seven editorial images. Python additionally retains the author portrait, biography and interface text. |
| 03 | Both browser books retain the Webb image and annotated variant and include more image assets overall. They preserve the page’s `en-US`. Python uses `en`. |
| 04 | Both browser books recover the page title and a longer body. Python’s output stops at 399 words and is titled “Untitled Webpage.” |
| 05 | Both browser books retain additional article screenshots. They preserve the document’s `en-GB` language tag. |
| 06 | Both browser books exactly match the Python reference’s measured body sequences, metadata, and image and navigation counts. |
| 07 | Python packages the Open Graph social-preview card. The page has no corresponding editorial image in the rendered article. |
| 08 | The extension retains both editorial images. Python also includes a portrait and placeholders. CSP blocks the bookmarklet loader and the fallback omits both editorial images. Both browser books retain Ka-Hing Cheung’s byline and the published reading time. |
| 09 | The only Python image is the author avatar. Both browser books omit it. |
| 10 | The browser books preserve the ten editorial images and retain text in the captured Substack markup. Python also embeds the avatar and keeps additional surrounding text. |
| 12 | Both browser books omit end-of-page Wikipedia material. The extension replay encountered HTTP 429 and suppressed further requests to the affected host. After CSP forced the bookmarklet fallback, the site recovered three images from cached public CORS responses. |
| 13 | Both browser books omit Wikipedia navigation and category material. The extension packages 40 images. CSP blocks the bookmarklet loader, and the site could not match the Apollo fallback image URLs to cached CORS responses. Python’s creator is an “Authority control databases” footer label. |
| 14 | The extension’s linked-story lookup reaches Dropbox’s current landing page and adds its artwork. The bookmarklet recovered the discussion through Algolia after CSP blocked the loader. The standalone site cannot fetch the linked Dropbox article. |
| 15 | The extension and standalone app both use Algolia for the discussion. Browser-enforced CSP still blocks source-page collection. |
| 16 | Body sequences, images, chapter and TOC structure, and metadata agree on the recorded Reddit response. This row measures API replay and EPUB packaging. |
| 17 | Both browser books now include nine Discourse posts. The bookmarklet preserves the crawler’s server-rendered posts when they are the source of the discussion. Python picked a short linked preview. |
| 18 | Both browser books include four more image assets than Python. The page identifies the author as Jordana Cepelewicz. Python’s byline includes a stray “December.” |
| 19 | Both browser books package the visible cover once. Python embeds two image assets. |
| 20 | Both browser books now include the Cascadia lead figure and four editorial cartoons. Python additionally packages the author portrait `schulz-kathryn.webp`. Browser language follows the page’s `en-US`. |
| 21 | The six browser images have the same alt-text sequence as the first six Python image placements. Python adds a duplicate author image. |
| 22 | Both browser books contain the gallery and preserve the classic-theme comment bodies, authors, and replies. Python’s second chapter consists of anonymous comment placeholders. The larger browser discussion lowers precision against that reference even though it restores the page text. |

The five CSP fallbacks still lose some source-page resources. The [additional live Hacker News check](parity-hn.md) tests a linked article and its three images separately from this corpus.


### Hacker News comment bodies

Comparing only comment bodies excludes the linked story, comments headings, discussion authors, navigation and source metadata. Row 14 has 4,584 comment-body words in each book, with 99.0% coverage and precision in both browser paths. Row 15 has 10,732 words in each and 98.8% coverage and precision in both browser paths. Run the same comparison with `--hn-comments-only`.

### Linked Hacker News article

The extension replay of [Hacker News item 50945257](https://news.ycombinator.com/item?id=50945257) preserved the linked article with 98.5% coverage and 98.8% precision relative to the supplied master EPUB. Both books have three images, two matching chapter headings, and the same TOC, package title, creator and language. To regenerate this separate case, run the commands below using ID 23 in a fresh directory. The live discussion can change. The standalone pasted-link result and its CORS limitation are documented separately. [Pasted-link comparison](parity-hn.md)

## Reproduce

Run the server in a separate terminal. All files in the replay directory are local generated artifacts.

```sh
uv run dala-server --port 8801
```

```sh
round=/tmp/dala-browser-scratch/round
ids=(1 2 3 4 5 6 7 8 9 10 12 13 14 15 16 17 18 19 20 21 22)
uv run python web/real/collect.py --root "$round" --phase fetch "${ids[@]}"
uv run python web/real/collect.py --root "$round" --phase convert "${ids[@]}"
(cd web && npm run build && node extension/build.mjs)
uv run python web/real/extension.py --root "$round"
uv run python web/real/extension.py --root "$round" --site web/build/site
uv run python web/real/compare.py --root "$round" --details --json "$round/metrics.json"
```

The scripts reuse existing files. To replay after a code change, choose a different `--output` EPUB filename and include it as a `--book` when comparing. To fetch a fresh publisher response, use a fresh replay directory. Each row’s `meta.json` holds its saved policy headers, and `*-requests.json` records loader CSP events and observed resource responses. `metrics.json` contains raw per-book metadata, counts, chapter headings, and TOC labels and nesting. Publisher availability, HTML and rate limits can change. Browser inputs and rendered artifacts stay in scratch.
