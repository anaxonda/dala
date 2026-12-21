"""Add the 21 comparison URLs in one batch using the published Pages app."""

from collections import Counter
import json
import os
from pathlib import Path
import tempfile
import time
from urllib.parse import urlsplit

from public_trial import Browser, CORE, NetworkLog, SCRATCH, URLS, check_disk, now

SITE = "https://anaxonda.github.io/dala/"
RELAY = "https://dala-page-relay.edibilia.workers.dev"
CHALLENGE_HOST = "challenges.cloudflare.com"
OUTPUT = SCRATCH / "public-pages-batch.json"


def run():
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "OPENROUTER_API_KEY", "DALA_PAID_LEDGER"):
        os.environ.pop(key, None)
    os.environ["BROWSER"] = "/bin/false"
    check_disk()
    start = time.monotonic()
    urls = {URLS[row][1]: row for row in CORE}
    network = NetworkLog(RELAY, None)
    assets = {}
    challenge_responses = Counter()
    challenge_frame_seen = False
    browser_errors = Counter()
    result = {"started": now(), "requested": len(urls)}
    with tempfile.TemporaryDirectory(dir=SCRATCH, prefix="public-pages-") as temp:
        with Browser("paste", Path(temp) / "profile") as browser:
            app = browser.context.new_page()
            network.attach(browser.context, app)

            def response(item):
                address = urlsplit(item.url)
                if address.hostname == CHALLENGE_HOST:
                    if address.path == "/turnstile/v0/api.js":
                        assets["turnstile_script"] = item.status
                    challenge_responses[item.status] += 1
                elif address.hostname == "anaxonda.github.io" and address.path in (
                        "/dala/", "/dala/index.html", "/dala/app.js", "/dala/relay-config.js"):
                    assets[address.path] = item.status

            def console(item):
                if item.type != "error":
                    return
                message = item.text.lower()
                if ("content security policy" in message or "content-security-policy" in message):
                    if CHALLENGE_HOST in message:
                        browser_errors["Turnstile CSP"] += 1
                    elif urlsplit(RELAY).hostname in message:
                        browser_errors["Relay CSP"] += 1
                    else:
                        browser_errors["Other CSP"] += 1
                elif "turnstile" in message:
                    browser_errors["Turnstile console error"] += 1
                if "relay-config.js" in message:
                    browser_errors["Relay config console error"] += 1

            app.on("response", response)
            app.on("console", console)
            app.on("pageerror", lambda _: browser_errors.update(["Pages JavaScript error"]))
            try:
                navigation = app.goto(SITE, wait_until="domcontentloaded", timeout=25000)
                result["site_status"] = navigation.status if navigation else None
                app.locator("#bookmark[href]").wait_for(state="attached", timeout=15000)
                app.locator("#links").fill("\n".join(urls))
                app.locator("#add").click(timeout=15000)
                dialog = app.get_by_role("dialog", name="Use the public page relay")
                consent = dialog.get_by_role("button", name="Use public relay", exact=True)
                skip = dialog.get_by_role("button", name="Skip relay", exact=True)
                deadline = time.monotonic() + 520
                verification_deadline = None
                skipped = False
                while time.monotonic() < deadline:
                    check_disk()
                    challenge_frame_seen |= any(urlsplit(frame.url).hostname == CHALLENGE_HOST for frame in app.frames)
                    if not app.locator("#queue").get_attribute("aria-busy"):
                        break
                    if not network.consent and consent.is_visible():
                        consent.click(timeout=5000)
                        network.consent = True
                        verification_deadline = time.monotonic() + 60
                        print("Published Pages prompted for relay consent.", flush=True)
                    elif network.consent and not skipped and skip.is_visible() and (
                            network.verified or time.monotonic() >= verification_deadline):
                        network.verification_timed_out = not network.verified
                        skip.click(timeout=5000)
                        skipped = True
                        print("Skipped the pending verification through the Pages dialog.", flush=True)
                    app.wait_for_timeout(500)
                else:
                    result["batch_timed_out"] = True
                if network.consent and not network.verified and time.monotonic() >= verification_deadline:
                    network.verification_timed_out = True
                result["skipped_verification"] = skipped
                alert = app.locator("#relay-error")
                if alert.is_visible():
                    result["relay_alert"] = alert.inner_text()
                result["queue_status"] = app.locator("#status").inner_text().split(" · ", 1)[0]
            except Exception as error:
                result["error"] = type(error).__name__
            rows = app.locator("#queue li").evaluate_all(
                """rows => rows.map(row => ({
                    state: row.querySelector('.queue-state')?.textContent.trim(),
                    source: row.querySelector('.queue-source a')?.href
                }))"""
            )
            result["queue_states"] = dict(Counter(row["state"] for row in rows))
            result["rows"] = [
                {"row": urls.get(row["source"]), "host": urlsplit(row["source"]).hostname, "state": row["state"]}
                for row in rows if row.get("source")
            ]
    result.update(finished=now(), elapsed_seconds=round(time.monotonic() - start, 2), site_assets=assets,
                  turnstile_http_statuses=dict(challenge_responses), turnstile_frame_seen=challenge_frame_seen,
                  turnstile_consent=network.consent, verification_timed_out=network.verification_timed_out,
                  browser_errors=dict(browser_errors), session_gets=len(network.sessions), relay_gets=len(network.calls),
                  relay_options=len(network.options), direct_fetches=network.direct, session_verified=network.verified,
                  session_statuses=dict(Counter(call["status"] for call in network.sessions)),
                  relay_statuses=dict(Counter(call["status"] for call in network.calls)),
                  options_statuses=dict(Counter(call["status"] for call in network.options)))
    OUTPUT.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({key: value for key, value in result.items() if key != "rows"}, indent=2), flush=True)


if __name__ == "__main__":
    run()
