# Browser engine EPUB parity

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
