"""Test the built Chromium extension's download and queue shortcuts headlessly.

Run with the repository Python environment after building the Chromium extension:
    python web/extension/test_shortcuts.py

Playwright sends the keys to the page, exercising the enabled in-page
shortcuts. Native browser commands are checked for bindings and registration.
"""

from contextlib import contextmanager
from http.server import ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

from test_e2e import ARTICLE_TITLE, BUILD, CAPTURED_TEXT, FixtureHandler, check_epub, wait_for

SHORTCUTS = {"download-page": "Ctrl+Shift+E", "add-to-queue": "Ctrl+Shift+Q"}
SERVER_BOOK = "shortcut-server.epub"
SCRATCH = Path("/tmp/dala-browser-scratch")


def server_book():
    output = io.BytesIO()
    with ZipFile(output, "w") as archive:
        archive.writestr("mimetype", "application/epub+zip")
        archive.writestr("fixture.xhtml", "<p>This file was returned by the local server fixture.</p>")
    return output.getvalue()


class ShortcutFixtureHandler(FixtureHandler):
    def respond(self, body, content_type, filename=None):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def respond_json(self, data):
        self.respond(json.dumps(data).encode(), "application/json")

    def do_GET(self):
        self.server.requests.append(("GET", self.path))
        if self.path == "/jobs/shortcut":
            self.respond_json({"job_id": "shortcut", "status": "completed"})
        elif self.path == "/jobs/shortcut/download":
            self.respond(self.server.book, "application/epub+zip", SERVER_BOOK)
        else:
            super().do_GET()

    def do_POST(self):
        self.server.requests.append(("POST", self.path))
        if self.path != "/jobs":
            self.send_error(404)
            return
        self.server.submissions.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.respond_json({"job_id": "shortcut"})


@contextmanager
def fixture_server():
    with ThreadingHTTPServer(("127.0.0.1", 0), ShortcutFixtureHandler) as server:
        server.requests = []
        server.submissions = []
        server.book = server_book()
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server
        finally:
            server.shutdown()
            thread.join()


def completed_download(worker, downloads):
    items = worker.evaluate("chrome.downloads.search({state: 'complete'})")
    if not items:
        return None
    assert len(items) == 1, items
    files = list(downloads.glob("*.epub"))
    if not files:
        return None
    assert len(files) == 1, files
    return files[0], items[0]["url"]


def check_shortcuts(chromium, server, scratch, engine):
    extension = BUILD / "extension-chromium"
    downloads = scratch / f"{engine}-downloads"
    downloads.mkdir()
    base = f"http://127.0.0.1:{server.server_port}"
    url = f"{base}/article?engine={engine}"
    context = chromium.launch_persistent_context(
        scratch / engine,
        executable_path=os.getenv("CHROMIUM_BIN", "/usr/bin/chromium"),
        headless=True,
        args=[
            f"--disable-extensions-except={extension}",
            f"--load-extension={extension}",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
        ],
    )
    try:
        worker = next(iter(context.service_workers), None)
        if worker is None:
            worker = context.wait_for_event("serviceworker", timeout=15000)
        commands = worker.evaluate("chrome.runtime.getManifest().commands")
        assert {name: commands[name]["suggested_key"]["default"] for name in SHORTCUTS} == SHORTCUTS
        assert worker.evaluate("chrome.commands.onCommand.hasListeners()")
        worker.evaluate("""([engine, serverUrl]) => chrome.storage.local.set({
            dalaEngine: engine,
            keyboardShortcutsEnabled: true,
            savedOptions: {server_url: serverUrl, output_format: 'epub', no_images: true}
        })""", [engine, base])

        article = context.pages[0]
        article.goto(url, wait_until="load")
        article.get_by_text(CAPTURED_TEXT, exact=True).wait_for()
        session = context.new_cdp_session(article)
        session.send("Browser.setDownloadBehavior", {"behavior": "allow", "downloadPath": str(downloads)})
        opened = []
        context.on("page", lambda page: opened.append(page))

        server.requests.clear()
        article.keyboard.press("Control+Shift+KeyE")
        download, download_url = wait_for(lambda: completed_download(worker, downloads), timeout=25)
        assert not opened, [page.url for page in opened]
        if engine == "auto":
            assert download.read_bytes() == server.book
            assert ("GET", "/ping") in server.requests
            assert server.requests.count(("POST", "/jobs")) == 1
            assert ("GET", "/jobs/shortcut/download") in server.requests
            payload = server.submissions[0]
            assert payload["output_format"] == "epub"
            assert len(payload["sources"]) == 1
            source = payload["sources"][0]
            assert source["url"] == url
            assert CAPTURED_TEXT in source["html"]
        else:
            check_epub(download.read_bytes())
            assert download_url.startswith(worker.evaluate("'blob:' + chrome.runtime.getURL('')"))
            assert not any(path == "/ping" or path.startswith("/jobs") for _, path in server.requests)
            wait_for(lambda: not worker.evaluate("chrome.offscreen.hasDocument()"))

        article.bring_to_front()
        if engine == "auto":
            article.keyboard.press("Control+Shift+KeyQ")
            queue = wait_for(lambda: worker.evaluate(
                "async () => (await chrome.storage.local.get('urlQueue')).urlQueue"
            ))
            assert [(item["url"], item["title"]) for item in queue] == [(url, ARTICLE_TITLE)]
            assert not opened, [page.url for page in opened]
        else:
            with context.expect_page(timeout=15000) as new_page:
                article.keyboard.press("Control+Shift+KeyQ")
            app = new_page.value
            app.wait_for_url("chrome-extension://*/app/index.html**")
            row = app.locator("#queue li").filter(has=app.get_by_role("link", name=url, exact=True))
            row.get_by_text("Ready", exact=True).wait_for()
            assert len(opened) == 1
            assert not worker.evaluate("async () => (await chrome.storage.local.get('urlQueue')).urlQueue")
            assert not any(path == "/ping" or path.startswith("/jobs") for _, path in server.requests)
        assert server.requests.count(("POST", "/jobs")) == int(engine == "auto")
    finally:
        context.close()


def main():
    if shutil.disk_usage(BUILD.parent).free < 2**31:
        raise RuntimeError("The shortcut tests require 2 GiB of free space on the checkout volume.")
    SCRATCH.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=SCRATCH, prefix="dala-shortcuts-") as temporary:
        with fixture_server() as server, sync_playwright() as playwright:
            for engine in ("auto", "browser"):
                check_shortcuts(playwright.chromium, server, Path(temporary), engine)
                print(f"{engine}: Ctrl+Shift+E downloaded an EPUB and Ctrl+Shift+Q added the page to its queue.")


if __name__ == "__main__":
    main()
