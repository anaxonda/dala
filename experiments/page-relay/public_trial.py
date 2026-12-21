"""Compare the public Pages paste UI with the master popup in headless Chromium."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from bookmarklet_live import BASE, CORE, SITE_DIR
from file_browser import Browser
import file_master
from parity_files import SCRATCH, URLS, Runner, git, now, server
from report import report

OUT = SCRATCH / "public-results"
ROW_TIMEOUT = 180
VERIFICATION_TIMEOUT = 45


def relay_origin(argument):
    parsed = urlsplit(argument)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment):
        raise argparse.ArgumentTypeError("Provide the HTTPS origin of the deployed public relay.")
    return f"https://{parsed.netloc}"


def serve_site_asset(route):
    name = urlsplit(route.request.url).path.removeprefix("/dala/") or "index.html"
    asset = (SITE_DIR / name).resolve()
    if asset.is_relative_to(SITE_DIR.resolve()) and asset.is_file():
        route.fulfill(path=asset, headers={"Cache-Control": "no-store"})
    else:
        route.abort()


class NetworkLog:
    """Record response metadata only. Never read request headers or response bodies."""

    def __init__(self, relay, page_url):
        self.relay = urlsplit(relay).netloc
        self.page_url = page_url
        self.calls = []
        self.sessions = []
        self.options = []
        self.direct = 0
        self.challenge = False
        self.consent = False
        self.verification_timed_out = False
        self.requests = {}

    def attach(self, context, page):
        session = context.new_cdp_session(page)
        session.send("Network.enable")
        session.on("Network.requestWillBeSent", self.request)
        session.on("Network.responseReceived", self.response)
        session.on("Network.responseReceivedExtraInfo", self.extra_response)
        session.on("Network.loadingFinished", self.complete)
        session.on("Network.loadingFailed", self.failed)

    def request(self, event):
        request = event["request"]
        parsed = urlsplit(request["url"])
        method = request["method"]
        if parsed.hostname == "challenges.cloudflare.com":
            self.challenge = True
        if parsed.netloc != self.relay:
            if (event.get("type") in ("Fetch", "XHR") and parsed.scheme in ("http", "https")
                    and parsed.netloc != urlsplit(BASE).netloc
                    and parsed.hostname != "challenges.cloudflare.com"):
                self.direct += 1
            return
        if parsed.path == "/session":
            kind = "session"
        elif parsed.path == "/":
            target = parse_qs(parsed.query).get("url", [""])[0]
            kind = "page" if target == self.page_url else "resource"
        else:
            return
        record = dict(method=method, kind=kind, status=0, source=None, error=None, subrequests=0,
                      mime=None, seconds=None)
        if method == "OPTIONS":
            self.options.append(record)
        elif method == "GET" and kind == "session":
            self.sessions.append(record)
        elif method == "GET":
            self.calls.append(record)
        else:
            return
        self.requests[event["requestId"]] = (event["timestamp"], record)

    def response(self, event):
        response = event["response"]
        self.record_response(event["requestId"], response["status"], response["headers"])

    def extra_response(self, event):
        self.record_response(event["requestId"], event["statusCode"], event["headers"])

    def record_response(self, request_id, status, headers):
        entry = self.requests.get(request_id)
        if entry is None:
            return
        _, record = entry
        headers = {name.lower(): value for name, value in headers.items()}
        record["status"] = status
        record["source"] = headers.get("x-relay-source") or record["source"]
        record["error"] = headers.get("x-relay-error") or record["error"]
        record["mime"] = headers.get("content-type") or record["mime"]
        count = headers.get("x-relay-requests", "")
        if count.isdecimal():
            record["subrequests"] = int(count)
        mime = (record["mime"] or "").lower()
        if mime.startswith("image/"):
            record["kind"] = "image"
        elif record["kind"] == "resource" and mime.startswith(("text/html", "application/xhtml+xml")):
            record["kind"] = "page"

    def complete(self, event):
        entry = self.requests.get(event["requestId"])
        if entry is not None:
            start, record = entry
            record["seconds"] = round(event["timestamp"] - start, 3)

    def failed(self, event):
        self.complete(event)
        entry = self.requests.get(event["requestId"])
        if entry is not None:
            _, record = entry
            if not record["error"]:
                record["error"] = event.get("corsErrorStatus", {}).get("corsError") or "network failure"

    @property
    def verified(self):
        return any(200 <= call["status"] < 300 and not call["error"] for call in self.sessions)

    def verification_failure(self):
        if self.verified:
            return None
        rejected = next((call for call in reversed(self.sessions) if call["status"] >= 400), None)
        if rejected:
            suffix = f" ({rejected['error']})" if rejected["error"] else ""
            return f"Public relay session returned HTTP {rejected['status']}{suffix}."
        if self.sessions:
            return "The public relay session did not complete successfully."
        if self.challenge or self.consent:
            return "Headless Chromium did not obtain a public relay session through Turnstile."
        return None


class Trial:
    def __init__(self, browser, relay):
        self.browser = browser
        self.context = browser.context
        self.relay = relay
        self.context.route(BASE + "**", serve_site_asset)

    def run(self, url, folder):
        start = time.monotonic()
        result = dict(started=now())
        network = NetworkLog(self.relay, url)
        downloads = []
        output = folder / "paste.epub"

        def watch(page):
            network.attach(self.context, page)
            page.on("download", lambda item: downloads.append(item))

        try:
            app = self.browser._web_app(url, "default", "")
            watch(app)
            app.locator("#download").click()
            self.wait_for_conversion(app, network)
            status = app.locator("#status").inner_text()
            if not status.startswith("EPUB ready."):
                result["error"] = ("Page needs capture" if "marked pages" in status
                                   else "The paste UI could not finish the EPUB.")
            else:
                download = next((item for item in downloads if item.page == app), None)
                if download is None:
                    download = app.wait_for_event("download", timeout=5000)
                with ZipFile(download.path()) as book:
                    if book.read("mimetype") != b"application/epub+zip" or book.testzip():
                        raise ValueError("Invalid EPUB")
                download.save_as(output)
                download.delete()
                result["bytes"] = output.stat().st_size
        except Exception as error:
            output.unlink(missing_ok=True)
            result["error"] = type(error).__name__
        finally:
            for page in self.context.pages:
                page.close()
        diagnostic = network.verification_failure()
        if diagnostic:
            result["relay_diagnostic"] = diagnostic
        if "error" in result and diagnostic:
            result["error"] = diagnostic
        result.update(finished=now(), seconds=round(time.monotonic() - start, 2), direct=network.direct,
                      calls=network.calls, sessions=network.sessions, options=network.options,
                      turnstile_requested=network.challenge, verification_timed_out=network.verification_timed_out)
        return result

    @staticmethod
    def wait_for_conversion(app, network):
        deadline = time.monotonic() + ROW_TIMEOUT
        verification_deadline = None
        dialog = app.get_by_role("dialog", name="Use the public page relay")
        consent = dialog.get_by_role("button", name="Use public relay", exact=True)
        skip = dialog.get_by_role("button", name="Skip relay", exact=True)
        while time.monotonic() < deadline:
            if app.evaluate("""() => document.querySelector('#status')?.textContent &&
                                      !document.querySelector('#queue')?.hasAttribute('aria-busy')"""):
                return
            if verification_deadline is None and consent.is_visible():
                consent.click(timeout=5000)
                network.consent = True
                verification_deadline = time.monotonic() + VERIFICATION_TIMEOUT
            if (verification_deadline is not None and not network.verification_timed_out
                    and time.monotonic() >= verification_deadline
                    and not network.verified):
                network.verification_timed_out = True
                if skip.is_visible():
                    skip.click(timeout=5000)
                else:
                    raise TimeoutError("Public relay verification did not complete.")
            app.wait_for_timeout(250)
        raise TimeoutError("The paste UI did not finish.")


def check_disk():
    if shutil.disk_usage(ROOT).free < 2**31 or shutil.disk_usage(SCRATCH).free < 600e6:
        raise RuntimeError("Disk limit reached.")


def run(rows, relay):
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "OPENROUTER_API_KEY", "DALA_PAID_LEDGER"):
        os.environ.pop(key, None)
    os.environ["BROWSER"] = "/bin/false"
    SCRATCH.mkdir(exist_ok=True)
    check_disk()
    if not (SITE_DIR / "index.html").is_file():
        raise FileNotFoundError("Build web/build/site before running the public trial.")
    config = SITE_DIR / "relay-config.js"
    if not config.is_file() or relay not in config.read_text():
        raise RuntimeError("Configure the built Pages app to use the public origin passed to --relay.")
    OUT.mkdir(exist_ok=True)
    file_master.CONVERSION_TIMEOUT_SECONDS = ROW_TIMEOUT
    ref = git("rev-parse", "master^{commit}")
    branch = git("rev-parse", "HEAD")
    with tempfile.TemporaryDirectory(dir=SCRATCH) as temp:
        work = Path(temp)
        os.environ["DALA_DEBUG_DIR"] = str(work / "debug")
        with server(work, ref) as checkout, ThreadPoolExecutor(1) as pool, Browser("paste", work / "paste-profile") as client:
            master = Runner("master", work, checkout)
            trial = Trial(client, relay)
            try:
                for number in rows:
                    check_disk()
                    url = URLS[number][1]
                    folder = OUT / f"{number:02}"
                    folder.mkdir(exist_ok=True)
                    print(now(), number, "start", flush=True)
                    with tempfile.TemporaryDirectory(dir=OUT, prefix=f".{number:02}-") as staging:
                        stage = Path(staging)
                        job = pool.submit(master.run, url, "default", stage, 0)
                        start = time.monotonic()
                        paste = trial.run(url, stage)
                        old = job.result()
                        old["seconds"] = round((datetime.fromisoformat(old["finished"])
                                                - datetime.fromisoformat(old["started"])).total_seconds(), 2)
                        data = dict(url=url, master=ref, branch=branch, paths=dict(master=old, paste=paste),
                                    paired_seconds=round(time.monotonic() - start, 2))
                        for name in ("master.epub", "paste.epub"):
                            if (stage / name).exists():
                                (stage / name).replace(folder / name)
                            else:
                                (folder / name).unlink(missing_ok=True)
                        (stage / "run.json").write_text(json.dumps(data, indent=2) + "\n")
                        (stage / "run.json").replace(folder / "run.json")
                    print(number, paste.get("bytes", paste.get("error")), "seconds", paste["seconds"],
                          "sessions", len(paste["sessions"]), "GETs", len(paste["calls"]),
                          "OPTIONS", len(paste["options"]), flush=True)
                    if diagnostic := paste.get("relay_diagnostic"):
                        print(f"Stopping the public trial after row {number}. {diagnostic}", flush=True)
                        break
            finally:
                pool.submit(master.stack.close).result()
    report(OUT)
    table = OUT / "table.md"
    table.write_text(table.read_text().replace("../parity-out/page-relay/", ""))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--relay", required=True, type=relay_origin, help="Public relay HTTPS origin")
    parser.add_argument("--rows", type=int, nargs="+", choices=CORE, default=CORE)
    arguments = parser.parse_args()
    run(arguments.rows, arguments.relay)
