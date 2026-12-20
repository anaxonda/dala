# Image capture on public articles

Tested December 20, 2026 with headless Chromium 159. The installed path used a fresh profile with the unpacked Manifest V3 extension. The same generated **Add to Dala** bookmarklet handed the article to the extension in that profile and to the static Dala site in a separate profile. Both paths downloaded an EPUB from the queue without a Python server.

| Public article | Source patterns | Unpacked extension | Standalone bookmarklet |
| --- | --- | --- | --- |
| [The Guardian, The week in wildlife](https://www.theguardian.com/environment/gallery/2023/sep/15/the-week-in-wildlife-in-pictures) | 25 responsive pictures with captions, 24 using native lazy loading | 25 images and 25 captions | 25 images and 25 captions |
| [Data to Display, Integrating an interactive chart into a responsive web page](https://datatodisplay.com/blog/interactive-data-visualisation/integrating-interactive-chart-responsive-web-page/index.html) | Inline SVG chart | One SVG with chart labels | One SVG with chart labels |
| [WordPress.com, Around the Carousel Again](https://wordpress.com/blog/2012/07/12/around-the-carousel-again/) | Nine carousel thumbnails with responsive sources, one lead image, one author avatar | Nine gallery images and the lead image | Nine gallery images and the lead image |
| [The Pudding, The Structure of Stand-Up Comedy](https://pudding.cool/2018/02/stand-up/) | Four `img[data-src]` elements without a `src`, and two panels with an image background from CSS | All four photos and the shared CSS background | All four photos and the shared CSS background |
| [Longreads, How to Observe](https://longreads.com/2025/07/10/attention-ritual-art-observation/) | Two photos in a WordPress gallery with native lazy loading and responsive sources | Five image assets including the two gallery photos, plus one caption | Five image assets including the two gallery photos, plus one caption |

On the previous build, both paths lost all 25 Guardian photos and captions without reporting an omission. Both dropped the inline data chart. Filtering the source page’s code-toolbar sprite reduced the restored chart’s chapter from 36 image references to one. The WordPress bookmarklet reported 86 failed requests at add time and one missing image at conversion. The new queue and chapter each reported one omitted image when the harness excluded the author-avatar host, and the bookmarklet receiver also reported one missing image. Both paths reported one additional image omitted in The Pudding, beyond the four photos and the background verified in the EPUB.

For a controlled test, the harness blocked one Guardian photo after the article loaded. Both paths produced 24 image assets and all 25 captions. The extension added the notice when conversion identified the missing asset. The bookmarklet showed it immediately after capture.

| Where | Observed notice |
| --- | --- |
| Bookmarklet receiver | Added ✓ (1 in queue) · 1 image could not be fetched without the extension. |
| Extension queue after conversion | 1 image left out. Try reloading the article. |
| Bookmarklet queue | 1 image left out. Try adding this page with the extension. |
| Both download statuses | EPUB ready. 1 image left out. |
| Both EPUB chapters | 1 image was left out of this chapter because it could not be saved. |

## Reproduce

Run these commands from the repository root using the existing web dependencies and system Chromium.

```sh
npm --prefix web run build
node web/extension/build.mjs
node web/real/images.mjs
DALA_IMAGES_OMIT=1 node web/real/images.mjs guardian
```

The harness replays public publisher markup and permits image and stylesheet requests on the case's publisher and selected CDN hosts. It keeps the publisher URLs in Chromium, retains the returned CORS headers, and fetches one resource at a time per host. The first run needs public network access. Subsequent runs can set `DALA_IMAGES_OFFLINE=1` to use the cache at `/tmp/dala-browser-scratch/images`. Pass any case IDs to run a subset. Set `DALA_IMAGES_BUILD` to use a separate build directory or `DALA_IMAGES_PORT` if port 8820 is occupied. The test copies the built extension and site to a fresh temporary directory and cleans up browser profiles and downloads.

The tests cover publisher markup and CSS as supplied to Chromium, including lazy photo URLs that were still inactive in the source DOM. External publisher scripts, ads and tracking are blocked. Interactive chart controls and carousel navigation are outside the EPUB check. The chart is packaged as a static SVG, and the carousel becomes a sequence of images in the chapter.
