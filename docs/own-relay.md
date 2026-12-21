# Run your own relay

The shared relay is free and has a daily limit for everyone. Please don't use it for bulk downloads. Your own Worker uses your Cloudflare account’s [free plan allowances](https://developers.cloudflare.com/workers/platform/limits/). Only send public URLs. Anyone using the allowed origin and completing the widget can consume your budget.

1. Create a [Cloudflare account](https://dash.cloudflare.com/), choose Workers Free and register a workers.dev subdomain under **Workers & Pages**. Install Node.js 22.19 or later and Python 3. From a checkout of Dala’s `browser-engine` branch, install and sign in to the [Cloudflare CLI](https://github.com/cloudflare/cf).

   ```sh
   npm install -g cf@1.2.0
   cf auth login
   ```

2. Create a [managed Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/) for **anaxonda.github.io** when using the extension. That is where its helper tab runs. For a self-hosted reader using the library directly, use the reader’s hostname instead. Save the public site key and keep the widget secret private. The shared Worker accepts only the original site and widget.

3. Stage [worker.mjs](../relay/worker.mjs) outside the repository. Pick an unused Worker name and a positive numeric [rate limit namespace](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) unique to your account. The example sets `ALLOWED_ORIGIN` and `TURNSTILE_HOSTNAME` to their defaults. For a self-hosted reader, replace both with its HTTPS origin and widget hostname. Omit paths and trailing slashes.

   ```sh
   umask 077
   stage=$(mktemp -d)
   python3 relay/prepare.py --enable --name my-reader-relay \
     --origin https://anaxonda.github.io --hostname anaxonda.github.io \
     --namespace-id 812345 --output "$stage"
   ```

   The staged configuration defines the SQLite `DailyBudget` Durable Object with binding `BUDGET` and the `PER_IP` rate limit of 120 requests per minute. The daily cap is 20,000 attempts. No separate database setup is needed.

4. Deploy once with both secrets. Paste the **secret** when prompted. The command generates an independent `SESSION_KEY` and removes the temporary secrets file on exit. Keep secrets out of source control, browser settings and shell history.

   ```sh
   (
     set -e
     cd "$stage"
     trap 'rm -f secrets.json' EXIT
     python3 -c 'import getpass,json,secrets
   secret = getpass.getpass("Turnstile secret: ").strip()
   if not secret: raise SystemExit("Missing secret")
   print(json.dumps(dict(TURNSTILE_SECRET=secret, SESSION_KEY=secrets.token_urlsafe(32))))' > secrets.json
     cf deploy --prebuilt --secrets-file secrets.json
   )
   ```

5. In **Extension options → Relay**, enter the printed HTTPS Worker address and the **public site key**. Choose **Test**, then **Save relay settings**. Test reads [daily usage](relay.md#daily-usage). Try a blocked public article to check the widget and origin. For a library integration, pass the same pair to [dala.relay](bundle-api.md#public-url-relay). **Use the default** restores the shared relay.

For updates, repeat step 3 with a new temporary directory and the same identifiers. Run `(cd "$stage" && cf deploy --prebuilt --no-provision)` without a secrets file to preserve the existing secrets. Omit `--enable` to pause publisher reads.
