# Python EPUB goldens

The HTML, JSON, and image inputs are small synthetic snapshots written to match the
structures the drivers consume. The EPUB expectations were recorded by replaying them
through the Python drivers and EPUB writer at commit `b7484e7`. The replays run
offline and fail when the driver asks for an unrecorded response.

| Case | Input covered |
| --- | --- |
| HN | Firebase self post and a tree of comment items |
| Reddit | A two-listing JSON response with encoded self text and nested replies |
| Substack | Custom-domain HTML with publication metadata and the comments API |
| YouTube | Captured watch page with old and new transcript markup and timestamp links |
| WordPress | Article HTML with nested comments in a separate section |
| Forum | Captured XenForo thread with a linked second page and a quoted reply |
| Generic | Fetched article HTML with a lazy-loaded image and caption |

Each case directory contains a `case.json` with its Python driver name, source
`url`, optional `html` filename, and optional `options`. Its optional
`responses` object maps absolute request URLs to response objects with a
`file` path relative to the case directory, a `content_type`, an optional
`status` (default 200), and an optional `final_url` (default the request URL).

The `expected.json` describes actual EPUB contents. It includes package
`metadata` (title, creator, language), `chapters` in spine order with title,
href, and serialized XHTML body contents, recursive `navigation` entries with
titles and hrefs, and image hrefs, media types, and dimensions. It excludes ZIP
timestamps, generated identifiers, and shared stylesheet text.

Run the replays with `uv run pytest tests/test_golden_epubs.py`. Tests read
the expectations from disk. Changes to the Python reference behavior require
reviewing and updating the relevant expectations.
