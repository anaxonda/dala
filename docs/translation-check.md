# Live browser-engine translation check

On December 20, 2026, the smoke test fetched two public English articles and requested Spanish translations. It called the same TypeScript extraction and translation functions as the web app, using JSDOM for HTML parsing and Node fetch for live HTTPS. The run did not exercise browser CORS or EPUB packaging.

| Provider and article | Result |
| --- | --- |
| OpenRouter `openai/gpt-6-luna`. [Drainage basin](https://simple.wikipedia.org/wiki/Drainage_basin) | Passed in two batches. The article body went from 1,191 to 1,350 characters, and the HTML tag sequence and attributes were preserved across 64 elements. “Drainage basin” became “Cuenca hidrográfica.” The extracted title included the Wikipedia site suffix, which was also translated. |
| Google Translate `gtx`. [Karst](https://simple.wikipedia.org/wiki/Karst) | The 4,380-character article was extracted, but the first translation request returned HTTP 429. Small POST and GET diagnostics both received a redirect to Google's traffic challenge. One retry after a cooldown also returned HTTP 429. The live translation remains unverified. |

The [OpenRouter models API](https://openrouter.ai/api/v1/models) listed the exact requested model at $0.10 per million input tokens and $0.50 per million output tokens. OpenRouter reported $0.0002229 for the complete article run and $0.000136 for an earlier one-batch attempt. Total billed spend was **$0.0003589**. The smoke test caps each request at 1,024 output tokens and uses [provider price limits](https://openrouter.ai/docs/guides/routing/provider-selection) with no fallback. The production translator now reports provider rate limits and connectivity errors and suppresses the browser referrer on translation requests.

From the repository root, with the web dependencies installed:

```sh
node web/real/translation.mjs google
node web/real/translation.mjs openrouter /path/to/authorized.env
```

The OpenRouter command reads the key from the specified file in memory and prints usage and summary counts. Its fetch wrapper adds the output and price caps and turns off reasoning, while the production function builds the messages, batches the article and applies the results. Each run permits at most four paid batches with a combined ceiling below $0.04.
