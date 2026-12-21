# Public page relay

[Worker source](../relay/worker.mjs) · [Site configuration](../web/relay-config.ts) · [Bundle API](bundle-api.md#public-url-relay) · [Earlier controlled trial](relay-test.md)

The public endpoint is `https://dala-page-relay.edibilia.workers.dev`. Its public Turnstile site key is `0x4AAAAAAG6ASs5Z4FZo_YJb`. Both Dala and epub-tools share the origin `https://anaxonda.github.io`. The relay accepts that origin only for publisher reads and sessions. It cannot isolate different Pages projects on that origin.

To use another Worker, see [Run your own relay](own-relay.md). The extension reads the selected Worker and public site key from its settings. The helper tab receives these in its URL fragment. Its content script checks the address against extension storage before accepting requests. Web page messages cannot set or replace the relay. The extension defaults to the shared Worker. Its on/off switch does not change the hosted Dala site.

## Turn it off

In Workers & Pages select **dala-page-relay → Settings → Variables and Secrets**. Set the text variable `ENABLED` to `no` and deploy the change. Publisher and session requests then return HTTP 503 with `X-Relay-Error: disabled` before verification or publisher traffic. Set it to `yes` to resume. Do not delete the Durable Object to pause traffic. Direct reads still work. Removing the public site configuration disables that client alone.

## Daily usage

Poll [GET /usage](https://dala-page-relay.edibilia.workers.dev/usage) from a scheduled server job. No Origin, cookie or session is required. A successful response contains only these fields.

```json
{"day":"2026-12-21","used":123,"limit":20000,"enabled":true}
```

The example count is illustrative. The date is UTC. A missing row or a row from another date gives zero without resetting or incrementing the stored count. The endpoint stays available when `ENABLED=no` and then returns `enabled: false`. It uses the same per-IP rate limit, sends `Cache-Control: no-store` and has no CORS header. Treat a non-200 response as a failed poll.

## Request path

Use one `dala.relay({url, turnstileSiteKey, onSource, onError})` instance as the `fetcher` for both capture and export in a browser window. Direct anonymous reads run first. A failed eligible read prompts the reader before loading Turnstile by default. A [shell that has already obtained consent](bundle-api.md#public-url-relay) can set `consented: true` to show only an interactive check when required. The reader can decline. Use only public links. The Worker and possibly the Internet Archive see the full URL including query parameters. Never submit private or signed links.

The browser submits a proof to GET `/session` in the Authorization header. [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) must confirm the expected hostname and action `dala_relay`. A successful response grants ten minutes on the same client IP. The signed grant stays in memory. GET `/?url=…` needs that grant in the Authorization header. OPTIONS responds only to browser preflight for GET. Neither credentials nor cookies are sent to publishers.

A generic user agent requests only public HTTP or HTTPS destinations on default ports. Literal IPs, local names, credentials, and absent or non-public DNS results are rejected. Each of at most five redirects repeats the checks. Independent DNS resolution during the underlying fetch leaves a residual rebinding risk. Only HTML and XHTML up to 5 MB and images or PDFs up to 10 MB pass. PDFs require application/pdf and a %PDF- signature. The Worker discards publisher headers and returns sandboxed, no-store attachments. Never render publisher HTML as trusted application code.

For a publisher 403, 429 or recognized verification page, the Worker tries the latest available raw Wayback snapshot. `X-Relay-Source` is `live` or `wayback;<YYYYMMDDhhmmss>` in UTC. The client reports archive dates. Snapshots may be stale. A successful HTML response at an image URL still cannot supply picture bytes.

## Limits and operations

- The rate binding permits 120 requests per minute per IP [per Cloudflare location](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). A rate rejection returns 429 with `rate`.
- One [SQLite Durable Object](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) reserves up to 20,000 authenticated page or picture attempts per UTC day with one conditional statement. Failed upstream attempts count. The single row stores the day and count. A full budget returns 429 with `daily` and advice to retry after midnight UTC. A storage error fails closed. Session checks, preflights, failed authentication, redirects and archive lookups are outside that number. It is not a ceiling on Worker invocations or total network requests.
- One Worker, one managed widget limited to anaxonda.github.io, one rate binding and one SQLite Durable Object class with one named instance. No routes, DNS changes, KV, paid services or custom domains. Worker observability and Logpush are off. No application request logs. Platform and upstream processing still apply.
- Run `node relay/worker.test.mjs` with Node 22 and `cd web && npm run test:lib`. The [deployment helper](../relay/prepare.py) stages a disabled prebuilt project in private RAM by default. Use `--enable` only for an intended active release. Keep the existing script name, binding and object class. For an in-place update with the current secrets, use the CLI login and `cf deploy --prebuilt --no-provision` from that staging directory. Use its secret-file option only for initial provisioning or intentional rotation. Supply TURNSTILE_SECRET and an independent random SESSION_KEY only via protected secret storage. Never commit either. Rotating the signing key invalidates existing sessions. Clean the staging directory after deployment.

## Verification on 21 December 2026 UTC

The live Worker returned 503 while disabled. Enabled, it rejected an unauthorized origin (403), POST (405), missing grant (401), invalid proof (403) and a loopback target (400). An allowed preflight returned 204. Local tests covered the byte limits, redirects, mixed credentials, wrong hostname/action, IP binding, shared cap and day rollover, archive fallback and a blocked request before any publisher traffic. The browser and library tests used controlled responses for the positive session exchange, 401 refresh, redirects, pictures, archive notices and cap message.

[The published-site batch](../experiments/page-relay/public_batch.py) added all 21 parity URLs to the queue in 91.73 s. Eight rows were ready via direct reads and 13 needed capture. Chromium loaded the managed widget. After 60 seconds without a proof the test chose Skip relay. There were 23 direct fetches, zero session requests and zero relay reads. The [individual file runner](../experiments/page-relay/public_trial.py) also stopped on the first unsolved challenge. No production verification was bypassed. That automated run could not verify the authenticated path or compare its 21 EPUBs. The earlier 21-book controlled trial used different test credentials and transport.

## Owner verification on Android

The owner confirmed that Chromium on Android completed a live Turnstile check in epub-tools after a direct request to dcaulfield.com was blocked. The relay supplied the article and the resulting book had two chapters (247 KB). This verifies one authenticated production conversion with the earlier consent dialog. The new interaction-only UI was tested with mocked Turnstile callbacks. The full authenticated 21-page comparison remains outstanding.
