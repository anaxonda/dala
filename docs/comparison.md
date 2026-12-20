# Browser article extraction comparison

## Results

The 80 snapshots represent 64 hostnames. Dala averaged 0.962 F1, compared with 0.960 for raw Readability and 0.946 for Trafilatura. All three returned text for every page.

| Extractor | Mean precision | Mean recall | Mean F1 | Pages below 0.50 F1 |
| --- | ---: | ---: | ---: | ---: |
| Trafilatura | 0.938 | 0.972 | 0.946 | 1 |
| Readability | 0.930 | 0.994 | 0.960 | 0 |
| Dala TypeScript | 0.935 | 0.994 | 0.962 | 0 |

Dala’s cleanup improved F1 on 12 pages relative to raw Readability, tied on 67, and reduced F1 on one. Trafilatura scored higher than Dala on 40 pages and tied on 16. Dala’s 24 wins included larger gains on some snapshots. On the sampled Business Insider roundup, Dala scored 0.978 and Trafilatura scored 0.441. [Business Insider snapshot](https://github.com/scrapinghub/article-extraction-benchmark/blob/4a3bc979f76c0df73cb95fe272e2fc1b96f9f010/html/fde930b01859de8311c6a14f8aa8c72be0659b551367803deb6736cf3526cf2e.html.gz)

## Method

The benchmark uses 80 archived web pages with annotated article bodies from the Zyte Article Extraction Benchmark. It sorts the corpus's 181 item IDs and selects index `floor(i × 181 / 80)` for each `i` from 0 through 79. Each extractor gets the same decompressed HTML snapshot. [Zyte dataset and annotation format](https://github.com/scrapinghub/article-extraction-benchmark/tree/4a3bc979f76c0df73cb95fe272e2fc1b96f9f010)

- **Trafilatura 2.0.0** uses the Python Dala fallback's HTML options, with images and tables enabled. The library's comment-extraction default is also retained.
- **Mozilla Readability 0.6.0** parses the snapshot directly in jsdom 26.1.0.
- **Dala TypeScript** runs its generic article driver in the same jsdom version. It exercises the browser driver's cleanup and fallback logic without routing by site.

The runner converts each HTML result to text with the same DOM walker, case-folds the text, and compares counts of consecutive four-word sequences with the reference body. Precision measures how much extracted text matches, and recall measures how much reference text was recovered. Precision, recall, and F1 are averaged separately across pages, with zero scores for empty results. This metric counts repeated text and rewards local word order. The corpus tests article-body text. The separate golden fixtures cover driver routing, comments, media, and EPUB output.

## Reproduce

From the Dala repository root, with Node.js 22 and uv installed:

```sh
git clone https://github.com/scrapinghub/article-extraction-benchmark /tmp/dala-article-corpus
git -C /tmp/dala-article-corpus checkout 4a3bc979f76c0df73cb95fe272e2fc1b96f9f010
npm ci --prefix web
uv run python web/benchmark/compare.py /tmp/dala-article-corpus --details /tmp/dala-extraction-scores.json
```

The JSON file records per-page URLs, scores, and extractor errors. The extraction and scoring run locally from the corpus files.
