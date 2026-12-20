# Recorded EPUB parity in Chromium

Both the unpacked Chromium extension and the standalone bookmarklet downloaded all seven recorded fixtures. Each path achieved **100% coverage and precision** on the normalized four-word sequences in every fixture. Both paths matched all seven package titles, creators and languages, the order and titles of all 11 spine chapters, the hierarchy and destinations of all 13 table-of-contents entries, and the single recorded image.

| Fixture | Extension coverage | Bookmarklet coverage | Precision, both paths | Spine chapters | TOC entries | Embedded images |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Forum | 100% | 100% | 100% | 1 | 3 | 0 |
| Generic | 100% | 100% | 100% | 1 | 1 | 1 |
| Hacker News | 100% | 100% | 100% | 2 | 2 | 0 |
| Reddit | 100% | 100% | 100% | 2 | 2 | 0 |
| Substack | 100% | 100% | 100% | 2 | 2 | 0 |
| WordPress | 100% | 100% | 100% | 2 | 2 | 0 |
| YouTube | 100% | 100% | 100% | 1 | 1 | 0 |

The generic EPUB contains one 256 × 180 PNG with the recorded image's alt text and a valid link from its chapter. The forum's two TOC subentries jump to their respective page headings. The Hacker News, Reddit, Substack and WordPress discussions retain their chapters. The Substack extractor uses the publisher's body container and renders the article title once in the opening chapter.

## Replay setup

Playwright loads each fixture at its original URL in a fresh headless Chromium profile. It opens the built Dala site at a synthetic HTTPS origin, reads the generated bookmarklet, runs it on the article, and downloads the EPUB using the queue's **Download EPUB** button. In the extension path the injected page marker hands the article to the unpacked extension. In the standalone path the bookmarklet loads the built capture script and hands off to the static site.

The replay serves only built static files and the recorded fixture responses. It aborts all unrecorded HTTP requests and disables Chromium hostname resolution. Hacker News and Reddit have API recordings only, so an empty HTML document gives the bookmarklet a page to run on. The Hacker News extension tried an Algolia endpoint absent from the recording, then fell back to the recorded Firebase items. The Substack paths tried an unrecorded post lookup, then used the recorded HTML and comments API. No Python server, live article fetch or translation service was used.

Coverage counts the fraction of the Python EPUB's four-word sequences that appear in the browser EPUB. Precision counts the fraction in the opposite direction. The comparison normalizes Unicode and case and skips generated source links, navigation controls and post metadata. It keeps visible headings. TOC targets are compared by spine position and fragment to account for different EPUB filenames. The Python expectations come from the [seven golden fixtures](../tests/fixtures/golden/README.md). The results cover these synthetic captures on desktop Chromium.

## Reproduce

```sh
npm --prefix web run build
node web/extension/build.mjs
uv run python web/real/fixtures.py \
  --json /tmp/dala-browser-scratch/fixtures-results.json \
  --output /tmp/dala-browser-scratch/recorded
```

Pass a fixture name to replay it alone, or `--mode extension` or `--mode bookmarklet` to select one path. The JSON records the comparison details and unrecorded request attempts. Omit `--output` to remove the downloaded EPUBs after comparison.
