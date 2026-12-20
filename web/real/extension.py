"""Make EPUBs from cached public pages using Chromium's extension or bookmarklet."""
import argparse
from hashlib import sha256
import json
from mimetypes import guess_type
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path("/tmp/dala-browser-scratch/round")
BUILD = Path(__file__).resolve().parents[1] / "build"
SITE = "https://anaxonda.github.io/dala/"
MAX_RESOURCE_BYTES = 12 * 1024 * 1024


def convert(context, folder: Path, output: Path, site: Path | None, cache_only: bool):
    meta = json.loads((folder / "meta.json").read_text())
    url = meta["finalUrl"]
    cache = folder / "resources"
    cache.mkdir(exist_ok=True)
    stats = {}
    limited = set()
    outcome = {}
    shared_cache = {}
    for info in cache.glob("*.json"):
        saved = json.loads(info.read_text())
        if saved.get("headers", {}).get("access-control-allow-origin") == "*":
            shared_cache[saved["url"]] = info
    page = app = None

    def handle(route):
        request = route.request
        address = request.url
        parsed = urlsplit(address)
        if site and address.startswith(SITE):
            name = parsed.path.rsplit("/", 1)[-1]
            if name in {"index.html", "app.js", "reader.js", "style.css", "capture.js"}:
                if name == "capture.js":
                    outcome["loader"] = "requested"
                mime = "text/javascript" if name.endswith(".js") else guess_type(name)[0]
                return route.fulfill(path=site / name, content_type=mime)
            return route.abort()
        host = parsed.hostname
        if host in {"localhost", "127.0.0.1", "::1"} or "translate" in host and "google" in host:
            return route.abort()
        if meta.get("captureType") == "reddit-api":
            if address == url:
                return route.fulfill(content_type="text/html", body="<!doctype html><title>Reddit</title>")
            if address.split("?")[0] == url.rstrip("/") + ".json":
                return route.fulfill(content_type="application/json", path=folder / "page.html")
        if address == url and request.resource_type in {"document", "fetch", "xhr"}:
            # CSP accepts multiple policies as a comma-separated list.
            headers = {}
            for name, key in (("content-security-policy", "csp"),
                              ("content-security-policy-report-only", "cspReportOnly")):
                if meta.get(key):
                    headers[name] = ", ".join(meta[key])
            return route.fulfill(path=folder / "page.html", content_type="text/html; charset=utf-8", headers=headers)
        # Disable publisher resources while the conversion engine fetches what it needs.
        if request.resource_type not in {"fetch", "xhr"}:
            return route.abort()
        origin = request.headers.get("origin", "")
        key = sha256(f"{address}\n{origin}".encode()).hexdigest()
        body, info = cache / key, cache / (key + ".json")
        if not info.exists() and address in shared_cache:
            info = shared_cache[address]
            body = info.with_suffix("")
        if not info.exists():
            if cache_only:
                stats[address] = "cache miss"
                return route.abort()
            if host in limited:
                stats[address] = 429
                return route.fulfill(status=429, body="")
            try:
                response = route.fetch(timeout=8000, max_retries=0)
                status = response.status
                headers = {name: value for name, value in response.headers.items() if name in {
                    "content-type", "access-control-allow-origin", "access-control-allow-credentials",
                    "cross-origin-resource-policy", "x-content-type-options",
                }}
                data = response.body() if response.ok else b""
                response.dispose()
                if len(data) > MAX_RESOURCE_BYTES:
                    status, data = 413, b""
                body.write_bytes(data)
                info.write_text(json.dumps({"status": status, "headers": headers, "url": address}))
            except Exception:
                stats[address] = 0
                return route.abort()
        saved = json.loads(info.read_text())
        if saved["status"] == 429:
            limited.add(host)
        stats[address] = saved["status"]
        return route.fulfill(status=saved["status"], headers=saved["headers"], body=body.read_bytes())

    patterns = ("https://**/*", "http://**/*")
    for pattern in patterns:
        context.route(pattern, handle)
    try:
        if site:
            app = context.new_page()
            app.goto(SITE + "index.html", wait_until="domcontentloaded", timeout=60000)
            bookmark = app.locator("#bookmark[href]")
            bookmark.wait_for(state="attached")
            bookmark_url = bookmark.get_attribute("href")
            assert bookmark_url.startswith("javascript:")
        page = context.new_page()
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        if site:
            assert page.locator('html[data-dala="1"]').count() == 0
            page.evaluate("""() => {
                window.dalaCspEvents = [];
                addEventListener('securitypolicyviolation', e => {
                    if (e.blockedURI.startsWith('https://anaxonda.github.io') ||
                        e.effectiveDirective === 'require-trusted-types-for') {
                        window.dalaCspEvents.push({directive:e.effectiveDirective, disposition:e.disposition});
                    }
                });
            }""")
            # Execute the bookmark as browser chrome would. Evaluating the installed
            # code avoids testing a page-triggered javascript: navigation instead.
            page.evaluate(unquote(bookmark_url.removeprefix("javascript:")))
            app.locator("#queue li").wait_for(timeout=180000)
        else:
            page.locator('html[data-dala="1"]').wait_for(state="attached")
            with context.expect_page() as new_page:
                page.evaluate("window.postMessage({type:'dala:add',id:1},location.origin)")
            app = new_page.value
            app.locator("#queue li").wait_for()
            assert app.url.startswith("chrome-extension://")
        outcome["receipt"] = app.locator("#queue li").first.inner_text()
        with app.expect_download(timeout=180000) as download:
            app.locator("#download").click()
        download.value.save_as(output)
        with ZipFile(output) as epub:
            if epub.read("mimetype") != b"application/epub+zip" or epub.testzip() is not None:
                output.unlink()
                raise ValueError("Invalid EPUB")
        app.locator("#download:enabled").wait_for()
        outcome["status"] = app.locator("#status").inner_text()
        print(folder.name, outcome["status"], len(stats), "requests", flush=True)
    except Exception as exc:
        outcome["error"] = str(exc)
        if app and not app.is_closed() and app.locator("#status").count():
            outcome["status"] = app.locator("#status").inner_text(timeout=1000)
        raise
    finally:
        if site and page and not page.is_closed():
            outcome["cspEvents"] = page.evaluate("window.dalaCspEvents || []")
            if any(event["disposition"] == "enforce" for event in outcome["cspEvents"]):
                outcome["loader"] = "blocked by CSP"
        outcome["requests"] = stats
        (folder / (output.stem + "-requests.json")).write_text(json.dumps(outcome, indent=2) + "\n")
        for pattern in patterns:
            context.unroute(pattern, handle)
        for tab in context.pages:
            tab.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extension", type=Path, default=BUILD / "extension-chromium")
    parser.add_argument("--site", type=Path, help="Run a standalone bookmarklet using the given site build")
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--output")
    parser.add_argument("--cache-only", action="store_true", help="Block uncached requests for supporting resources")
    parser.add_argument("ids", nargs="*", type=int)
    args = parser.parse_args()
    extension = args.extension.resolve()
    if not args.site and not (extension / "manifest.json").is_file():
        parser.error(f"No extension manifest in {extension}")
    if args.site and not (args.site / "capture.js").is_file():
        parser.error(f"No capture.js in {args.site}")
    if not args.output:
        args.output = "bookmarklet.epub" if args.site else "extension.epub"
    failed = False
    with sync_playwright() as playwright:
        chromium = playwright.chromium
        browser = chromium.launch(executable_path="/usr/bin/chromium") if args.site else None
        for i in args.ids or sorted(int(p.parent.name) for p in args.root.glob("[0-9][0-9]/meta.json")):
            folder = args.root / f"{i:02}"
            output = folder / args.output
            if output.exists():
                continue
            with TemporaryDirectory(dir=args.root.parent) as profile:
                context = browser.new_context() if browser else chromium.launch_persistent_context(
                    profile, executable_path="/usr/bin/chromium", headless=True,
                    args=[f"--load-extension={extension}", f"--disable-extensions-except={extension}"],
                )
                context.set_default_timeout(15000)
                try:
                    convert(context, folder, output, args.site, args.cache_only)
                except Exception as exc:
                    failed = True
                    print(folder.name, str(exc), flush=True)
                finally:
                    context.close()
        if browser:
            browser.close()
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
