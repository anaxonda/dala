# Hacker News pasted-link comparison

On December 20, 2026, the standalone Dala site downloaded an EPUB for Hacker News item 50945257 in Chromium. I pasted the URL and clicked **Download EPUB** with no extension or bookmarklet. Algolia returned the discussion over CORS. Chromium blocked the request for the linked publisher page because its response lacked an `Access-Control-Allow-Origin` header. The publisher returned HTTP 200 when requested directly. [Hacker News discussion](https://news.ycombinator.com/item?id=50945257) · [Publisher article](https://www.dcaulfield.com/memorisation-chatgpt)

The queue reported that the linked article could not be saved and offered a link to open it. The EPUB had a separate **Article** chapter with the same notice and a link to the publisher. The discussion was available without opening either page in a separate tab.

| Check | Python master | Standalone browser |
| --- | --- | --- |
| Title, creator, language | We Still Need to Memorise, cauliflower99, English | Same |
| Contents | Article → HN Comments | Same |
| Article chapter | Publisher text and three embedded images | Source links and instructions to add the linked article |
| Comments | 95 | 94 |
| Comment navigation | Parent, next sibling, thread root, next thread | Same, with every control resolving to a comment |
| Size | 274,588 bytes | 24,619 bytes |

The browser preserved all 94 comment bodies that shared an ID with the Python output, after whitespace normalization. The saved Algolia response omitted the master-only comment, ID 50981291.

The first run used live public responses. The comparison table uses a replay of the saved Algolia response through the updated browser build, with the publisher request blocked to reproduce the observed CORS failure. The separate [extension replay](parity-live.md#linked-hacker-news-article) retrieved the publisher article and all three images. See [chapter screenshots](parity-samples/README.md).
