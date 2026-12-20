"""Replay cached public articles at their original URLs in the unpacked extension."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path("/tmp/dala-browser-scratch/round")
BUILD = Path(__file__).resolve().parents[1] / "build/extension-chromium"


def convert(context, folder: Path, output: Path):
    meta = json.loads((folder / "meta.json").read_text())
    url = meta["finalUrl"]
    page = context.new_page()
    cache = folder / "resources"
    cache.mkdir(exist_ok=True)
    stats = {}
    limited = set()

    def handle(route):
        request = route.request
        address = request.url
        if urlsplit(address).hostname in {"localhost", "127.0.0.1", "::1"}:
            raise AssertionError("Unexpected localhost request")
        if meta.get("captureType") == "reddit-api":
            if address == url:
                return route.fulfill(content_type="text/html", body="<!doctype html><title>Reddit</title>")
            if address.split("?")[0] == url.rstrip("/") + ".json":
                return route.fulfill(content_type="application/json", path=folder / "page.html")
        if address == url:
            return route.fulfill(
                path=folder / "page.html", content_type="text/html; charset=utf-8",
                headers={"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"},
            )
        # Only the extension fetches secondary resources. Ignore page analytics,
        # scripts and thumbnails. Cache image/API responses across repeat runs.
        if request.resource_type not in {"fetch", "xhr"}:
            return route.abort()
        key = sha256(address.encode()).hexdigest()
        body, info = cache / key, cache / (key + ".json")
        if not info.exists():
            if urlsplit(address).hostname in limited:
                stats[address] = 429
                return route.fulfill(status=429, body="")

            try:
                response = route.fetch(headers={"User-Agent": "Mozilla/5.0"}, timeout=12000)
                status = response.status
                mime = response.headers.get("content-type", "application/octet-stream")
                data = response.body() if response.ok else b""
                response.dispose()
                body.write_bytes(data)
                info.write_text(json.dumps({"status": status, "mime": mime, "url": address}))
            except Exception:
                stats[address] = 0
                return route.abort()
        saved = json.loads(info.read_text())
        if saved["status"] == 429:
            limited.add(urlsplit(address).hostname)
        stats[address] = saved["status"]
        return route.fulfill(status=saved["status"], content_type=saved["mime"], body=body.read_bytes())

    context.route("https://**/*", handle)
    context.route("http://**/*", handle)
    try:
        page.goto(url, wait_until="domcontentloaded")
        page.locator('html[data-dala="1"]').wait_for(state='attached')
        with context.expect_page() as new_page:
            page.evaluate("window.postMessage({type:'dala:add',id:1},location.origin)")
        app = new_page.value
        app.locator("#queue li").wait_for()
        assert app.url.startswith("chrome-extension://")
        with app.expect_download(timeout=180000) as download:
            app.locator("#download").click()
        download.value.save_as(output)
        with ZipFile(output) as epub:
            assert epub.read("mimetype") == b"application/epub+zip"
            assert epub.testzip() is None
        app.locator('#download:enabled').wait_for()
        print(folder.name, app.locator("#status").inner_text(), len(stats), "requests", flush=True)
        (folder / (output.stem + "-requests.json")).write_text(json.dumps(stats))
        app.locator("#queue button").click()
        app.locator("#queue li").wait_for(state="detached")
        app.locator("#books button").last.click()
        app.locator("#books li").wait_for(state="detached")
    finally:
        context.unroute("https://**/*", handle)
        context.unroute("http://**/*", handle)
        for tab in context.pages[1:]:
            tab.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extension", type=Path, default=BUILD)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--output", default="extension.epub")
    parser.add_argument("ids", nargs="*", type=int)
    args = parser.parse_args()
    extension = args.extension.resolve()
    assert (extension / "manifest.json").exists()
    with TemporaryDirectory(dir=args.root.parent) as profile, sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            profile, executable_path="/usr/bin/chromium", headless=True,
            args=[f"--load-extension={extension}", f"--disable-extensions-except={extension}"],
        )
        context.set_default_timeout(15000)
        try:
            for i in args.ids or sorted(int(p.name) for p in args.root.glob('[0-9][0-9]')):
                folder = args.root / f"{i:02}"
                output = folder / args.output
                if not output.exists():
                    convert(context, folder, output)
        finally:
            context.close()


if __name__ == "__main__":
    main()
