# Temporary page relay trial

This is an isolated experiment. No release build imports it. The [trial report](../../docs/relay-test.md) describes the limits of the test credentials and signed quota. Rerunning the file comparison requires no network or account. From the repository root run

```sh
node --test experiments/page-relay/worker.test.mjs
.venv/bin/python -B experiments/page-relay/report.py parity-out/page-relay
```

To repeat the live trial, obtain separate approval for a temporary Worker first. Use a fresh, private RAM directory at `/tmp/dala-browser-scratch/page-relay` and the existing browser and Python environment. Build the site at the intended revision and check the local `master` ref. Use headless Chromium only.

1. Use `cf cli search "deploy prebuilt worker"` and `cf deploy --help`. Similarly check list and delete. Verify the test name is unused with `cf workers list` across all pages. Abort on a collision. Never overwrite another script.
2. Run `.venv/bin/python -B experiments/page-relay/prepare.py` from the repository. This creates the prebuilt tree, a new signing key and a rate limit namespace in RAM. Keep the same directory and counters throughout the trial.
3. With umask 077 in that RAM directory, put the [documented dummy verification secret](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) in the JSON object in `testing.json` under `TURNSTILE_SECRET` and the dummy client response in `proof`. Use only the CLI login. Run `cf deploy --prebuilt --no-provision --secrets-file testing.json` there. Save just the resulting HTTPS workers.dev origin in `endpoint`. Keep CLI output private.
4. From the repository run `TMPDIR=/tmp/dala-browser-scratch DALA_PARITY_PORT=8874 .venv/bin/python -Bu experiments/page-relay/measure.py`. Optional `--rows 3 6` selects a subset. Move any existing row folders aside before repeating them. The harness serves local site assets at the production origin in a clean test profile. Only external fetch transport changes. The master popup uses its own profile and loopback server.
5. **On success or failure**, immediately remove only the test Worker created in step 3 with `cf workers delete dala-page-relay-test --force`. Verify its absence in a fresh account list. Bindings belong to the script. No separately provisioned services are needed.
6. Copy just `results` to a fresh ignored evidence folder. Remove the private trial directory. Run the report command above with the copied path. Use the generated table in the report. The HTML and EPUB links require the local evidence.
