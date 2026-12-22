"""Exercise the built, temporary extensions without a Python Dala server.

Run with the repo's Python environment after building both extensions:
    python web/extension/test_e2e.py
"""

import concurrent.futures
import io
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import quote
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from file_browser import ChromiumDownloads


BUILD = Path(__file__).resolve().parents[1] / "build"
PAGES_ORIGIN = "https://anaxonda.github.io"
CAPABILITIES = ["capture", "cookies", "tabs", "capture-url"]
ARTICLE_TITLE = "An article captured by Dala"
CAPTURED_TEXT = "This paragraph came from the rendered page."
CAPTURED_LARGE_TEXT = "This paragraph came from the oversized rendered page."
PAGE = f"""<!DOCTYPE html>
<html><head><title>{ARTICLE_TITLE}</title></head>
<body><article><h1>{ARTICLE_TITLE}</h1>
{("<p>A reading fixture contains enough text to be recognized as a full article. "
  "The fixture avoids external servers and always produces the same response.</p>") * 8}
</article><script>
document.querySelector('article').append(Object.assign(document.createElement('p'), {{
    textContent: '{CAPTURED_TEXT}'
}}))
</script></body></html>""".encode()

BOOKMARKLET = """() => new Promise(resolve => {
    const receive = event => {
        if (event.source !== window || event.data?.type !== 'dala:added') return;
        window.removeEventListener('message', receive);
        resolve(event.data.ok);
    };
    window.addEventListener('message', receive);
    window.postMessage({type: 'dala:add', id: 'test'}, location.origin);
    setTimeout(() => resolve(false), 5000);
})"""

PAGE_BRIDGE = """probeAdd => new Promise(resolve => {
    const result = {pong: null, added: null};
    const receive = event => {
        if (event.source !== window || event.origin !== location.origin) return;
        if (event.data?.type === 'dala:pong') result.pong = event.data;
        if (event.data?.type === 'dala:added' && event.data.id === 'privacy-check') {
            result.added = event.data;
        }
    };
    window.addEventListener('message', receive);
    window.postMessage({type: 'dala:ping'}, location.origin);
    if (probeAdd) window.postMessage({type: 'dala:add', id: 'privacy-check'}, location.origin);
    setTimeout(() => {
        window.removeEventListener('message', receive);
        resolve({
            ...result,
            marker: document.documentElement.dataset.dalaExtension ?? null,
            legacyMarker: document.documentElement.dataset.dala ?? null
        });
    }, 1000);
})"""


def check_page_bridge(result, version=None):
    assert result["marker"] == version, result
    if version is None:
        assert result["legacyMarker"] is None, result
        assert result["pong"] is None, result
        assert result["added"] is None, result
    else:
        pong = result["pong"]
        assert pong is not None and pong["version"] == version, result
        assert pong["capabilities"] == CAPABILITIES, result


def check_chromium_bridge(page, version=None):
    if version is not None:
        page.wait_for_function(
            "version => document.documentElement.dataset.dalaExtension === version",
            arg=version,
        )
    check_page_bridge(page.evaluate(PAGE_BRIDGE, version is None), version)


class FixtureHandler(BaseHTTPRequestHandler):
    def record_chromium_request(self):
        if self.path.startswith("/chromium-server/"):
            self.server.chromium_requests = getattr(self.server, "chromium_requests", 0) + 1

    def do_GET(self):
        self.record_chromium_request()
        page = b'{"status": "ok", "pdf_available": true}' if self.path.endswith("/ping") else PAGE
        if self.path.endswith("?large=1"):
            page = PAGE.replace(b"</head>", b"<script>/*" + b"x" * 1_500_000 + b"*/</script></head>")
            page = page.replace(CAPTURED_TEXT.encode(), CAPTURED_LARGE_TEXT.encode())
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        self.wfile.write(page)

    def do_POST(self):
        self.record_chromium_request()
        self.send_error(501)

    def log_message(self, *_):
        pass


def wait_for(check, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(0.1)
    raise AssertionError("Timed out waiting for the extension")


def check_epub(data, title=None, captured_text=CAPTURED_TEXT):
    with zipfile.ZipFile(io.BytesIO(data)) as epub:
        assert epub.read("mimetype") == b"application/epub+zip"
        xhtml = b"".join(epub.read(name) for name in epub.namelist() if name.endswith(".xhtml"))
        assert captured_text.encode() in xhtml
        if title:
            package = next(name for name in epub.namelist() if name.endswith(".opf"))
            assert f"<dc:title>{title}</dc:title>".encode() in epub.read(package)


def tools_epub(app):
    """Make the listed pages into a book on the "Reading queue & books" page, and download it."""
    app.locator("#make").click()
    menu = app.locator("#result-books details.menu").first
    menu.locator("summary").click(timeout=60000)
    with app.expect_download() as download:
        menu.locator("button", has_text=re.compile("EPUB")).first.click()
    return download.value.path().read_bytes()


def check_tools_reader(app):
    """The reader runs there: its packaged script, its style, and a way back."""
    refused = []
    app.on("console", lambda message: "Content Security Policy" in message.text and refused.append(message.text))
    app.locator("#book-list").get_by_role("button", name="Read").first.click()
    frame = app.frame_locator("#reader-frame")
    frame.locator(".bar #view-btn").click()
    frame.locator("#view-btn[aria-expanded=true]").wait_for()
    assert not refused, refused
    frame.locator("#bt-back").click()
    app.locator("#reader").wait_for(state="hidden")


def chromium_test(url, scratch, server=None):
    extension = BUILD / "extension-chromium"
    with sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            scratch / "chromium",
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
                worker = context.wait_for_event("serviceworker")
            manifest = worker.evaluate("chrome.runtime.getManifest()")
            version = manifest["version"]
            worker.evaluate("chrome.storage.local.set({savedOptions:{server_url:'http://127.0.0.1:9'}})")
            assert manifest["action"]["default_popup"] == "popup.html"
            popup_url = worker.evaluate("chrome.runtime.getURL('popup.html')")
            options_url = worker.evaluate("chrome.runtime.getURL('options.html')")

            context.route(f"{PAGES_ORIGIN}/**", lambda route: route.fulfill(
                body=PAGE, content_type="text/html; charset=utf-8"
            ))
            article = context.pages[0]
            for path in ("/epub-tools/", "/dala/"):
                article.goto(PAGES_ORIGIN + path)
                check_chromium_bridge(article, version)
            for disallowed in (PAGES_ORIGIN + "/epub-tools-other/", url):
                article.goto(disallowed)
                check_chromium_bridge(article)

            options = context.new_page()
            options.goto(options_url)
            sites = options.locator("#dala-sites")

            def save_sites(addresses):
                sites.fill("\n".join(addresses))
                options.locator("#save-dala-sites").click()
                wait_for(lambda: worker.evaluate(
                    "async () => (await chrome.storage.local.get('dalaSites')).dalaSites"
                ) == addresses)

            save_sites([url])
            article.goto(url + "-other")
            check_chromium_bridge(article)
            article.goto(url)
            check_chromium_bridge(article, version)
            article_id = worker.evaluate(
                "async url => (await chrome.tabs.query({url}))[0].id", url
            )
            with context.expect_page() as new_tab:
                assert article.evaluate(BOOKMARKLET)
            app = new_tab.value
            app.wait_for_url("chrome-extension://*/tools/index.html**")
            row = app.locator(f'#queue li.ok[data-url="{url}"]')
            row.wait_for()
            check_epub(tools_epub(app))
            row.get_by_role("button", name="Remove").click()
            row.wait_for(state="detached")
            check_tools_reader(app)
            app.close()

            large_page = context.new_page()
            large_page.goto(url + "?large=1")
            check_chromium_bridge(large_page, version)
            with context.expect_page() as new_tab:
                assert large_page.evaluate(BOOKMARKLET)
            app = new_tab.value
            app.locator(f'#queue li.ok[data-url="{url}?large=1"]').wait_for()
            check_epub(tools_epub(app), captured_text=CAPTURED_LARGE_TEXT)
            app.close()
            large_page.close()

            wiki_url = "https://en.wikipedia.org/wiki/Fixture"
            wiki = context.new_page()
            wiki.route(wiki_url, lambda route: route.fulfill(
                body='<main id="mw-content-text"><article class="mw-parser-output" data-mw="'
                     + 'x' * 1_500_000 + '"><p>Article text</p><span class="geo-inline">'
                     '<a href="#coords">Coordinates</a></span></article></main>',
                content_type="text/html",
            ))
            wiki.goto(wiki_url)
            wiki.evaluate("""() => { setTimeout(() => {
                const image = document.createElement('img');
                image.className = 'wmamapbutton';
                document.querySelector('.geo-inline').prepend(image);
            }, 300) }""")
            captured = worker.evaluate("""async url => {
                const [tab] = await chrome.tabs.query({url});
                return (await chrome.tabs.sendMessage(tab.id, {action: 'dala-capture'})).html;
            }""", wiki_url)
            assert captured and "wmamapbutton" in captured and "Article text" in captured
            assert 'data-mw=' not in captured
            wiki.close()

            save_sites([])
            article.wait_for_function("!document.documentElement.hasAttribute('data-dala-extension')")
            check_chromium_bridge(article)
            # A reachable local fixture answers /ping. Browser only must
            # still take the browser path for the actual downloads below.
            base = url.rsplit("/", 1)[0] + "/chromium-server"
            worker.evaluate("url => chrome.storage.local.set({savedOptions:{server_url:url}})", base)
            engine = options.locator("#dala-engine")
            assert engine.input_value() == "auto"
            assert worker.evaluate("() => globalThis.dalaExtension.serverAvailable()")
            engine.select_option("browser")
            options.locator("#dala-engine-status", has_text="Using the browser engine.").wait_for()
            assert not worker.evaluate("() => globalThis.dalaExtension.serverAvailable()")
            options.reload()
            options.wait_for_function("document.querySelector('#dala-engine').value === 'browser'")
            options.close()
            server_before = server.chromium_requests if server else None
            direct_downloads = ChromiumDownloads(worker, article, scratch / "chromium" / "downloads")

            def download_from_popup(popup, button, title, timeout=15):
                before = direct_downloads.ids()
                previous_pages = context.pages
                popup.locator(button).click()
                path = wait_for(lambda: direct_downloads.completed(before), timeout=timeout)
                check_epub(path.read_bytes(), title)
                wait_for(lambda: not worker.evaluate("chrome.offscreen.hasDocument()"))
                new_pages = [page.url for page in context.pages if page not in previous_pages]
                assert not new_pages, new_pages
                if server:
                    assert server.chromium_requests == server_before

            def open_popup():
                popup = context.new_page()
                popup.goto(popup_url)
                popup.wait_for_function("typeof currentTab !== 'undefined' && currentTab !== null")
                # The toolbar popup itself is not a tab. Keep the article active
                # from the popup's perspective when opening its URL as a test tab.
                popup.evaluate(
                    "tab => { currentTab = tab; }",
                    {"id": article_id, "url": url, "title": ARTICLE_TITLE},
                )
                return popup

            popup = open_popup()
            popup.locator("#server-status.offline").wait_for()
            popup.locator("#translation-options summary").click()
            popup.evaluate("localStorage.setItem('dala:translation-cache', '{}')")
            popup.locator("#btn-clear-translation-cache").click()
            popup.get_by_text("Saved translations cleared.", exact=True).wait_for()
            assert popup.evaluate("localStorage.getItem('dala:translation-cache')") is None
            popup.locator("#opt-translation-target").fill("")
            popup.locator("#btn-test-translation").click()
            popup.get_by_text("Set a target language first.", exact=True).wait_for()

            popup.locator("#single-title").fill("Popup current page")
            download_from_popup(popup, "#btn-download-single", "Popup current page")

            # The tab reloads after the former three-second timeout. The
            # background must reacquire its content script and use the new DOM.
            popup = open_popup()
            article.set_content("<title>Just a moment...</title><main>Verifying you are human</main>")
            popup.locator("#single-title").fill("Just a moment...")
            article.evaluate("""() => {
                history.replaceState(null, '', '?__cf_chl_test=temporary')
                setTimeout(() => {
                    history.replaceState(null, '', location.pathname)
                    location.reload()
                }, 4500)
            }""")
            download_from_popup(popup, "#btn-download-single", ARTICLE_TITLE, timeout=35)

            queue_url = worker.evaluate("chrome.runtime.getURL('app/index.html')")
            queue = context.new_page()
            queue.goto(queue_url)
            queue.locator("#queue li").first.wait_for()
            saved_rows = queue.locator("#queue li").all_inner_texts()
            queue.close()

            popup = open_popup()
            worker.evaluate("chrome.storage.local.set({browserOpenBlocked:false})")
            article.set_content('<title>Museum</title><article></article><form id="challenge-form"></form>')
            before_downloads = direct_downloads.ids()
            before = time.monotonic()
            with context.expect_page(timeout=35000) as converted:
                popup.locator("#btn-download-single").click()
            converted.value.get_by_text(
                "Open the page, wait for the check to finish, then add it again.", exact=True
            ).wait_for()
            assert time.monotonic() - before >= 19
            # A failed capture must leave the earlier successful queue intact.
            assert converted.value.locator("#queue li").all_inner_texts() == saved_rows
            assert direct_downloads.ids() == before_downloads
            converted.value.close()
            worker.evaluate("chrome.storage.local.remove('browserOpenBlocked')")
            article.reload()

            popup = open_popup()
            popup.locator("#tab-queue").click()
            popup.locator("#btn-add-tab").click()
            popup.locator("#queue-list li").first.wait_for()
            popup.get_by_text("Paste or edit URLs", exact=True).click()
            popup.locator("#queue-editor").fill(url + "\n" + url + "?second=1")
            popup.locator("#bundle-title").fill("Popup queue bundle")
            download_from_popup(popup, "#btn-download-bundle", "Popup queue bundle")
        finally:
            context.close()


class Marionette:
    def __init__(self, connection):
        self.connection = connection
        self.stream = connection.makefile("rb")
        self.call_id = 0
        assert self.receive()["marionetteProtocol"] == 3

    def receive(self):
        length = b""
        while (byte := self.stream.read(1)) != b":":
            if not byte:
                raise EOFError("Firefox closed the Marionette connection")
            length += byte
        return json.loads(self.stream.read(int(length)))

    def call(self, command, **parameters):
        self.call_id += 1
        message = json.dumps([0, self.call_id, command, parameters]).encode()
        self.connection.sendall(str(len(message)).encode() + b":" + message)
        kind, identifier, error, result = self.receive()
        assert kind == 1 and identifier == self.call_id
        if error:
            raise AssertionError(f"{command}: {error}")
        return result

    def script(self, script, asynchronous=False):
        command = "WebDriver:ExecuteAsyncScript" if asynchronous else "WebDriver:ExecuteScript"
        return self.call(command, script=script, args=[], sandbox=None)["value"]


def firefox_test(url, scratch):
    extension = BUILD / "extension-firefox"
    version = json.loads((extension / "manifest.json").read_text())["version"]
    profile = scratch / "firefox"
    profile.mkdir()
    downloads = scratch / "downloads"
    downloads.mkdir()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    # Keep profiles isolated from any Dala server already running on this
    # machine. The article fixture stays directly reachable.
    pac = quote(
        'function FindProxyForURL(url, host) {'
        'return url.startsWith("http://127.0.0.1:8000/") ? "PROXY 127.0.0.1:9" : "DIRECT";'
        '}'
    )
    proxy_url = "data:application/x-ns-proxy-autoconfig," + pac
    (profile / "user.js").write_text(
        f'user_pref("marionette.port", {port});\n'
        'user_pref("network.proxy.type", 2);\n'
        f'user_pref("network.proxy.autoconfig_url", {json.dumps(proxy_url)});\n'
        'user_pref("network.proxy.allow_hijacking_localhost", true);\n'
        'user_pref("browser.download.folderList", 2);\n'
        'user_pref("browser.download.useDownloadDir", true);\n'
        'user_pref("browser.download.always_ask_before_handling_new_types", false);\n'
        'user_pref("devtools.console.stdout.content", true);\n'
        f'user_pref("browser.download.dir", {json.dumps(str(downloads))});\n'
        'user_pref("browser.helperApps.neverAsk.saveToDisk", "application/epub+zip,application/octet-stream");\n'
    )
    firefox = os.getenv("FIREFOX_BIN", "/usr/bin/firefox")
    with (scratch / "firefox.log").open("w") as log:
        process = subprocess.Popen(
            [firefox, "--headless", "--no-remote", "--profile", str(profile), "--marionette"],
            stdout=log,
            stderr=subprocess.STDOUT,
        )
        try:
            def connect():
                if process.poll() is not None:
                    raise AssertionError((scratch / "firefox.log").read_text())
                try:
                    return socket.create_connection(("127.0.0.1", port), timeout=15)
                except ConnectionRefusedError:
                    return None

            with wait_for(connect, timeout=30) as connection:
                client = Marionette(connection)
                client.call("WebDriver:NewSession", capabilities={})
                client.call("Addon:Install", path=str(extension), temporary=True)
                client.call("WebDriver:Navigate", url=f"{PAGES_ORIGIN}/dala/")
                wait_for(lambda: client.script(
                    "return document.documentElement.dataset.dalaExtension"
                ) == version)
                check_page_bridge(client.script(
                    f"const done=arguments[0]; ({PAGE_BRIDGE})(false).then(done);",
                    asynchronous=True,
                ), version)
                client.call("WebDriver:Navigate", url=url)
                check_page_bridge(client.script(
                    f"const done=arguments[0]; ({PAGE_BRIDGE})(true).then(done);",
                    asynchronous=True,
                ))
                # Marionette's content commands reject privileged extension tabs.
                # The shortcut downloads the ordinary article even though it has
                # no access to the web page bridge.
                before = client.call("WebDriver:GetWindowHandles")
                client.call("WebDriver:PerformActions", actions=[{
                    "type": "key",
                    "id": "keyboard",
                    "actions": [
                        {"type": "keyDown", "value": "\ue009"},
                        {"type": "keyDown", "value": "\ue008"},
                        {"type": "keyDown", "value": "E"},
                        {"type": "keyUp", "value": "E"},
                        {"type": "keyUp", "value": "\ue008"},
                        {"type": "keyUp", "value": "\ue009"},
                    ],
                }])
                try:
                    epub = wait_for(lambda: next(iter(downloads.glob("*.epub")), None))
                except AssertionError as error:
                    raise AssertionError((scratch / "firefox.log").read_text()) from error
                wait_for(lambda: zipfile.is_zipfile(epub))
                assert len(client.call("WebDriver:GetWindowHandles")) == len(before)
                check_epub(epub.read_bytes())
        finally:
            process.terminate()
            process.wait(timeout=20)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="dala-extension-e2e-") as directory:
        scratch = Path(directory)
        with ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            url = f"http://127.0.0.1:{server.server_port}/article"
            try:
                with concurrent.futures.ThreadPoolExecutor(2) as executor:
                    tests = [
                        ("chromium_test", executor.submit(chromium_test, url, scratch, server)),
                        ("firefox_test", executor.submit(firefox_test, url, scratch)),
                    ]
                    for name, result in tests:
                        result.result()
                        print(f"{name}: verified the page bridge and downloaded an EPUB containing the rendered page")
            finally:
                server.shutdown()
