# Bookmarklet capture results

Open the [local review index](../parity-out/bookmarklet/index.html) from the checkout for EPUBs, diffs, and per-picture evidence.

Word retention counts master word occurrences found in the bookmarklet EPUB, ignoring case and order. Capture readability counts recorded master pictures whose pixels the bookmarklet could read. Final pictures count images in the bookmarklet EPUB. Matched pictures count the master images paired by the EPUB diff. The final aggregate also counts unavailable downloads against their references.

20 of 21 recorded cases had a completed EPUB comparison. 0 of 21 expected cases have no run record.

Across completed comparisons, word retention was 92.0% (88,895/96,664 master word occurrences). The median per-page retention was 97.6%. Word totals were 96,664 master and 92,915 bookmarklet.

The completed bookmarklet EPUBs contained 129 final pictures and matched 104/137 master pictures.

The capture could read 127/144 recorded pictures (88.2%).

Including failed downloads as zero, the bookmarklet retained 90.5% of reference words (88,895/98,254) and matched 104/144 recorded pictures (72.2%).

## Capture readability by category

| Category | Pictures | Readable pictures | Readability |
| --- | --- | --- | --- |
| same | 10 | 10/10 | 100.0% |
| cors | 117 | 117/117 | 100.0% |
| blocked | 7 | 0/7 | 0.0% |
| absent | 10 | 0/10 | 0.0% |

## Page results

| Page | Master words | Bookmarklet words | Word retention | Same | CORS | Blocked | Absent | Readable | Final pictures | Matched master pictures | Handoff | Loader | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [01](../parity-out/bookmarklet/01/index.html) <https://www.theguardian.com/science/2022/jul/11/nasa-james-webb-telescope-ancient-galaxy-images> | 902 | 922 | 97.2% | 0 | 4 | 0 | 0 | 4/4 | 3 | 3/4 | window | loaded | worse — 1 unmatched image |
| [02](../parity-out/bookmarklet/02/index.html) <https://arstechnica.com/science/2022/07/the-other-firsts-the-rest-of-the-first-five-webb-telescope-images/> | 882 | 934 | 96.1% | 0 | 8 | 0 | 0 | 8/8 | 8 | 8/8 | window | loaded | worse — 96.1% of word occurrences retained |
| [03](../parity-out/bookmarklet/03/index.html) <https://science.nasa.gov/asset/webb/webbs-first-deep-field-unveiled-nircam-image/> | 1,459 | 1,513 | 92.9% | 0 | 0 | 0 | 0 | 0/0 | 9 | 0/0 | window | loaded | worse — 92.9% of word occurrences retained |
| [04](../parity-out/bookmarklet/04/index.html) <https://danluu.com/navigate-url/> | 1,886 | 1,883 | 99.8% | 0 | 0 | 0 | 0 | 0/0 | 0 | 0/0 | file | loaded | same — Comparable text, TOC and illustrations |
| [05](../parity-out/bookmarklet/05/index.html) <https://simonwillison.net/2024/Dec/31/llms-in-2024/> | 6,937 | 7,324 | 99.4% | 0 | 0 | 1 | 0 | 0/1 | 0 | 0/1 | window | loaded | worse — 1 unmatched image |
| [06](../parity-out/bookmarklet/06/index.html) <https://jvns.ca/blog/2024/09/12/reasons-i--still--love-fish/> | 2,375 | 2,376 | 100.0% | 3 | 0 | 0 | 0 | 3/3 | 3 | 3/3 | window | loaded | same — Comparable text, TOC and illustrations |
| [07](../parity-out/bookmarklet/07/index.html) <https://jakearchibald.com/2021/cors/> | 4,539 | 4,540 | 99.7% | 1 | 0 | 0 | 0 | 1/1 | 1 | 1/1 | window | loaded | same — Comparable text, TOC and illustrations |
| [08](../parity-out/bookmarklet/08/index.html) <https://blog.cloudflare.com/how-we-scaled-nginx-and-saved-the-world-54-years-every-day/> | 1,800 | 1,800 | 98.0% | 5 | 0 | 0 | 0 | 5/5 | 0 | 0/5 | window | CSP blocked | worse — 5 unmatched images |
| [09](../parity-out/bookmarklet/09/index.html) <https://www.astralcodexten.com/p/book-review-contest-2024-winners> | 1,278 | 1,234 | 96.4% | 0 | 6 | 0 | 0 | 6/6 | 1 | 1/6 | window | CSP blocked | worse — 5 unmatched images |
| [10](../parity-out/bookmarklet/10/index.html) <https://www.experimental-history.com/p/the-experimental-history-experiment> | 1,916 | 1,838 | 95.7% | 0 | 15 | 0 | 0 | 15/15 | 11 | 11/15 | window | CSP blocked | worse — 4 unmatched images |
| [12](../parity-out/bookmarklet/12/index.html) <https://en.wikipedia.org/wiki/History_of_the_book> | 11,132 | 10,926 | 98.1% | 0 | 27 | 0 | 0 | 27/27 | 27 | 24/27 | window | CSP blocked | worse — 3 unmatched images |
| [13](../parity-out/bookmarklet/13/index.html) <https://en.wikipedia.org/wiki/Apollo_11> | 24,701 | 24,258 | 97.9% | 0 | 54 | 0 | 0 | 54/54 | 53 | 51/54 | window | CSP blocked | worse — 3 unmatched images |
| [14](../parity-out/bookmarklet/14/index.html) <https://news.ycombinator.com/item?id=8863> | 4,857 | 4,604 | 94.2% | 0 | 0 | 0 | 0 | 0/0 | 0 | 0/0 | window | CSP blocked | worse — Linked article missing |
| [15](../parity-out/bookmarklet/15/index.html) <https://news.ycombinator.com/item?id=36160198> | 10,769 | 10,778 | 100.0% | 0 | 0 | 0 | 0 | 0/0 | 0 | 0/0 | window | CSP blocked | same — Comparable text, TOC and illustrations |
| [17](../parity-out/bookmarklet/17/index.html) <https://discourse.julialang.org/t/simple-approachable-example-highlighting-the-usage-of-a-stiff-ode-solver-in-diffeq/102741> | 155 | 720 | 97.4% | 0 | 1 | 0 | 0 | 1/1 | 5 | 0/1 | window | loaded | worse — 1 unmatched image |
| [18](../parity-out/bookmarklet/18/index.html) <https://www.quantamagazine.org/the-year-in-math-20241216/> | 1,499 | 1,542 | 99.9% | 1 | 0 | 0 | 0 | 1/1 | 6 | 1/1 | window | loaded | same — Comparable text, TOC and illustrations |
| [19](../parity-out/bookmarklet/19/index.html) <https://aeon.co/essays/why-language-might-be-the-optimal-self-regulating-system> | 3,171 | 3,154 | 99.4% | 0 | 2 | 0 | 0 | 2/2 | 1 | 1/2 | window | loaded | worse — 1 unmatched image |
| [20](../parity-out/bookmarklet/20/index.html) <https://www.newyorker.com/magazine/2015/07/20/the-really-big-one> | 6,397 | 1,117 | 16.9% | 0 | 0 | 6 | 0 | 0/6 | 0 | 0/6 | window | loaded | worse — 6 unmatched images |
| [21](../parity-out/bookmarklet/21/index.html) <https://www.smithsonianmag.com/smithsonian-institution/laptops-powered-american-revolution-180958253/> | 1,590 | — | 0% (no book) | 0 | 0 | 0 | 7 | 0/7 | — | 0/7 | failed | CSP blocked | worse — no bookmarklet EPUB |
| [22](../parity-out/bookmarklet/22/index.html) <https://wordpress.com/blog/2012/07/12/around-the-carousel-again/> | 412 | 2,781 | 79.9% | 0 | 0 | 0 | 0 | 0/0 | 1 | 0/0 | window | loaded | worse — 79.9% of word occurrences retained |
| [23](../parity-out/bookmarklet/23/index.html) <https://news.ycombinator.com/item?id=50945257> | 9,597 | 8,671 | 90.1% | 0 | 0 | 0 | 3 | 0/3 | 0 | 0/3 | window | CSP blocked | worse — Linked article missing |
