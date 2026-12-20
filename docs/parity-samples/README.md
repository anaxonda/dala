# Open matching EPUBs

These are first-page renders of the actual downloaded books, using MuPDF at 520 × 690 with a 14-point base font. MuPDF follows the first content entry in each EPUB’s table of contents. A reader can choose a different font, margin or page break.

| Case | Python | Extension | Bookmarklet |
| --- | --- | --- | --- |
| Article with image | ![Python article](generic-python-chapter1.png) | ![Extension article](generic-extension-chapter1.png) | ![Bookmarklet article](generic-bookmarklet-chapter1.png) |
| Forum | ![Python forum](forum-python-chapter1.png) | ![Extension forum](forum-extension-chapter1.png) | ![Bookmarklet forum](forum-bookmarklet-chapter1.png) |
| Hacker News | ![Python HN](hn-python-chapter1.png) | ![Extension HN](hn-extension-chapter1.png) | ![Bookmarklet HN](hn-bookmarklet-chapter1.png) |

## Owner’s Hacker News link

The extension fetched the full article. The pasted link on the standalone site retrieved the discussion. The first chapter explains how to add the article separately. The pasted-link screenshot uses the recorded response and a blocked publisher request.

| Master in MuPDF | Extension in MuPDF | Pasted link in MuPDF |
| --- | --- | --- |
| ![Master article](master-chapter1.png) | ![Extension article](credit-extension-chapter1.png) | ![Missing article notice](browser-replay-chapter1.png) |

| Dala reader | |
| --- | --- |
| [Title page with both sources](credit-extension-title.png) | [Linked article](reader-extension-article.png) |
| [Pasted book title page](browser-replay-title.png) | [Comments with navigation](browser-replay-chapter2.png) |

## Regenerate five sets of books

Run from the repository root with Chromium at `/usr/bin/chromium`, Python development and browser dependencies, and Node.js 22.18 or later. Use a fresh output directory. The final step installs MuPDF temporarily for the comparison renders. You can open the earlier steps’ EPUBs without MuPDF.

```sh
mkdir -p /tmp/dala-browser-scratch
work=$(mktemp -d /tmp/dala-browser-scratch/parity.XXXXXX)
npm ci --prefix web
npm --prefix web run build
node web/extension/build.mjs
uv run --locked python scripts/compare_python_epubs.py --reference a975bc4 --keep-epubs "$work/python"
uv run --locked --extra browser python web/real/fixtures.py --strict --output "$work/browser"
uv run --no-project --with pymupdf python web/real/samples.py \
  --python "$work/python/checkout/server" --browser "$work/browser" --out "$work/samples"
ls "$work/samples"
```

Open the `*-python.epub`, `*-extension.epub` and `*-bookmarklet.epub` files for generic, forum, HN, Substack and YouTube. In the forum, check the page links in Contents. For HN and Substack, turn from the article to the separate comments chapter. Check the figure and caption in the generic article and the transcript timestamps in YouTube.

To capture Dala’s own reader, run `cd web` and `node real/reader.mjs "$work/reader" "$work"/samples/*.epub`. The browser only loads local files. The [live article procedure](../parity-live.md#reproduce) is separate.
