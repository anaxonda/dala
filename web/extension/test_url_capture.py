"""Exercise extensionCapture in both built extensions against local fixtures.

After building the web library and extensions, run:
    .venv/bin/python web/extension/test_url_capture.py
"""

import base64
from collections import Counter
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import select
import shutil
import socket
import subprocess
import tempfile
import threading
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from test_e2e import BUILD, Marionette, wait_for


PUBLISHER = "http://publisher.example.org"
ARTICLE = PUBLISHER + "/article"
IMAGE = PUBLISHER + "/illustration.png"
STORY_TEXT = "A fixture article reports how a museum catalogued its collection."
STORY = f"""<!doctype html><title>The museum catalogue</title>
<article><h1>The museum catalogue</h1>
<p>{STORY_TEXT} Each record includes an inventory number and an illustration
showing the object from several different perspectives.</p>
<figure><img src="/illustration.png" alt="Fixture illustration"></figure></article>""".encode()
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAeklEQVR4nO3PUQkAIBTAwFfG"
    "UMaxuSH8OITBAtxm7fN1wwUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEED"
    "WtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWPHYB+JL"
    "w4ii0biMAAAAASUVORK5CYII="
)
READER = b"""<!doctype html><title>Reader fixture</title>
<script type="module">
import {extensionCapture, extensionInfo} from '/lib/dala.js';
const controller = new AbortController();
const status = [];
const capture = async url => {
    try {
        return {capture: await extensionCapture(url, {
            signal: controller.signal, onStatus: value => status.push(value)
        })};
    } catch (error) {
        return {code: error.code ?? null, name: error.name, message: error.message};
    }
};
const probe = url => new Promise(resolve => {
    const id = crypto.randomUUID();
    const receive = event => {
        if (event.source === window && event.origin === location.origin &&
            event.data?.type === 'dala:captured-url' && event.data.id === id) {
            clearTimeout(timer);
            window.removeEventListener('message', receive);
            resolve(event.data);
        }
    };
    const timer = setTimeout(() => {
        window.removeEventListener('message', receive);
        resolve(null);
    }, 800);
    window.addEventListener('message', receive);
    window.postMessage({type:'dala:capture-url', id, url}, location.origin);
});
window.fixture = {capture, extensionInfo, controller, status, probe};
</script>"""


class CaptureFixture(BaseHTTPRequestHandler):
    def do_CONNECT(self):
        with self.server.request_lock:
            self.server.denied_connections.append(self.path)
        self.send_error(403)

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path.startswith("/fixture/"):
            host, _, path = url.path.removeprefix("/fixture/").partition("/")
            url = urlsplit(f"http://{host}/{path}")
        hosts = ("publisher.example.org", "private.example.org")
        if url.hostname in hosts:
            with self.server.request_lock:
                self.server.requests[url.geturl()] += 1
            if url.geturl() == IMAGE:
                return self.send_data(PNG, "image/png")
            if url.geturl() == PUBLISHER + "/blocked":
                return self.send_data(
                    b"<title>Just a moment...</title><h1>Verifying you are human</h1>"
                    b'<form id="challenge-form"></form>',
                    status=403,
                )
            if url.geturl() == PUBLISHER + "/slow":
                self.server.slow_started.set()
                while not self.server.release_slow.is_set():
                    readable, _, _ = select.select([self.connection], [], [], 0.1)
                    if readable and not self.connection.recv(1, socket.MSG_PEEK):
                        self.server.slow_cancelled.set()
                        return
            return self.send_data(STORY)
        if url.hostname is None and url.path == "/lib/dala.js":
            return self.send_data(self.server.library, "text/javascript")
        if url.hostname is None and url.path in ("/reading/", "/other/", "/reading/frame"):
            return self.send_data(READER)
        if url.hostname is None and url.path == "/frame-parent":
            return self.send_data(READER + b'<iframe src="/reading/frame"></iframe>')
        self.send_error(404)

    def send_data(self, data, content_type="text/html", status=200):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass  # Expected if the browser aborts before the fixture responds.

    def log_message(self, *_):
        pass


def prepare_extension(name, scratch, reader):
    """Configure the approved reader and route DNS and publisher reads to fixtures."""
    source = BUILD / f"extension-{name}"
    extension = scratch / source.name
    shutil.copytree(source, extension)
    (extension / "capture-fixture.js").write_text(f"""
(() => {{
    const api = globalThis.browser ?? globalThis.chrome;
    api.storage.local.set({{dalaSites: [{json.dumps(reader + "/reading/")}]}});
    const fetchNetwork = globalThis.fetch;
    globalThis.fetch = (input, init) => {{
        const url = new URL(input?.url ?? input);
        if (url.href.startsWith('https://cloudflare-dns.com/dns-query?')) {{
            const name = url.searchParams.get('name');
            if (!['publisher.example.org', 'private.example.org'].includes(name))
                throw new Error('Unexpected DNS lookup: ' + url);
            const a = ['A', '1'].includes(url.searchParams.get('type'));
            return Promise.resolve(Response.json({{
                Status: 0,
                Answer: a ? [{{name, type: 1, TTL: 60,
                    data: name === 'private.example.org' ? '192.168.1.1' : '93.184.215.14'}}] : []
            }}));
        }}
        if (['publisher.example.org', 'private.example.org'].includes(url.hostname)) {{
            // A loopback fixture requires a different address space from production.
            const fixture = {json.dumps(reader)} + '/fixture/' + url.hostname + url.pathname;
            return fetchNetwork(fixture, {{...init, targetAddressSpace: 'loopback'}});
        }}
        return fetchNetwork(input, init);
    }};
}})();
""")
    if name == "chromium":
        worker = extension / "worker.js"
        worker.write_text("importScripts('capture-fixture.js');\n" + worker.read_text())
    else:
        manifest = extension / "manifest.json"
        settings = json.loads(manifest.read_text())
        settings["background"]["scripts"].insert(0, "capture-fixture.js")
        manifest.write_text(json.dumps(settings))
    return extension


@contextmanager
def chromium_browser(extension, scratch, port):
    with sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            scratch / "chromium",
            executable_path=os.getenv("CHROMIUM_BIN", "/usr/bin/chromium"),
            headless=True,
            args=[
                f"--disable-extensions-except={extension}", f"--load-extension={extension}",
                f"--proxy-server=http://127.0.0.1:{port}",
            ],
        )
        try:
            page = context.pages[0]
            yield page.goto, lambda expression: page.evaluate("() => " + expression), lambda: context.pages
        finally:
            context.close()


@contextmanager
def firefox_browser(extension, scratch, port):
    profile = scratch / "firefox"
    profile.mkdir()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        marionette_port = sock.getsockname()[1]
    (profile / "user.js").write_text(
        f'user_pref("marionette.port", {marionette_port});\n'
        'user_pref("network.proxy.type", 1);\n'
        'user_pref("network.proxy.http", "127.0.0.1");\n'
        f'user_pref("network.proxy.http_port", {port});\n'
        'user_pref("network.proxy.ssl", "127.0.0.1");\n'
        f'user_pref("network.proxy.ssl_port", {port});\n'
        'user_pref("network.proxy.no_proxies_on", "127.0.0.1");\n'
    )
    log = scratch / "firefox.log"
    with log.open("w") as output:
        process = subprocess.Popen(
            [os.getenv("FIREFOX_BIN", "/usr/bin/firefox"), "--headless", "--no-remote",
             "--profile", str(profile), "--marionette"],
            stdout=output,
            stderr=subprocess.STDOUT,
        )
        try:
            def connect():
                if process.poll() is not None:
                    raise AssertionError(log.read_text())
                try:
                    return socket.create_connection(("127.0.0.1", marionette_port), timeout=60)
                except ConnectionRefusedError:
                    return None

            with wait_for(connect, timeout=30) as connection:
                client = Marionette(connection)
                client.call("WebDriver:NewSession", capabilities={})
                client.call("Addon:Install", path=str(extension), temporary=True)
                client.call("WebDriver:SetTimeouts", script=55000)

                def evaluate(expression):
                    return client.script(
                        f"const done=arguments[0]; Promise.resolve().then(() => {expression}).then(done, "
                        "error => done({scriptError: String(error)}));",
                        asynchronous=True,
                    )

                yield (
                    lambda url: client.call("WebDriver:Navigate", url=url),
                    evaluate,
                    lambda: client.call("WebDriver:GetWindowHandles"),
                )
        finally:
            process.terminate()
            process.wait(timeout=20)


def exercise(browser, reader, server):
    navigate, evaluate, tabs = browser

    def open_page(path):
        navigate(reader + path)
        wait_for(lambda: evaluate("Boolean(window.fixture)") is True)

    open_page("/other/")
    baseline = len(tabs())
    article = json.dumps(ARTICLE)
    assert evaluate("window.fixture.extensionInfo(300)") is None
    assert evaluate(f"window.fixture.probe({article})") is None
    refused = evaluate(f"window.fixture.capture({article})")
    assert refused.get("code") == "unsupported", refused

    open_page("/frame-parent")
    frame = "document.querySelector('iframe').contentWindow.fixture"
    wait_for(lambda: evaluate(f"Boolean({frame})") is True)
    assert evaluate(f"{frame}.extensionInfo(300)") is None
    assert evaluate(f"{frame}.probe({article})") is None
    refused = evaluate(f"{frame}.capture({article})")
    assert refused.get("code") == "unsupported", refused
    assert not server.requests, server.requests
    assert len(tabs()) == baseline

    open_page("/reading/")
    wait_for(lambda: evaluate("Boolean(document.documentElement.dataset.dalaExtension)") is True)
    capabilities = evaluate("window.fixture.extensionInfo()")
    assert "capture-url" in capabilities["capabilities"], capabilities

    for url in ("http://127.0.0.1/private", "http://private.example.org/private"):
        refused = evaluate(f"window.fixture.capture({json.dumps(url)})")
        assert refused.get("code") == "unsupported", refused
    assert not server.requests, server.requests
    assert len(tabs()) == baseline

    result = evaluate(f"window.fixture.capture({article})")
    capture = result.get("capture")
    assert capture is not None, (result, server.requests, server.denied_connections)
    assert capture["url"] == ARTICLE and capture["via"] == "extension", capture
    assert STORY_TEXT in capture["html"], capture
    assert capture.get("images", {}).get(IMAGE) == "data:image/png;base64," + base64.b64encode(PNG).decode(), capture
    assert "capturing" in evaluate("window.fixture.status")
    assert server.requests[ARTICLE] and server.requests[IMAGE], server.requests
    wait_for(lambda: len(tabs()) == baseline)

    blocked = evaluate(f"window.fixture.capture({json.dumps(PUBLISHER + '/blocked')})")
    assert blocked.get("code") == "blocked", blocked
    wait_for(lambda: len(tabs()) == baseline)

    slow = json.dumps(PUBLISHER + "/slow")
    evaluate(f"{{ window.pending = window.fixture.capture({slow}); return true; }}")
    assert server.slow_started.wait(timeout=15), server.requests
    try:
        aborted = evaluate("{ window.fixture.controller.abort(); return window.pending; }")
        assert aborted.get("name") == "AbortError", aborted
        assert server.slow_cancelled.wait(timeout=10), "Capture cancellation did not close the publisher request"
        wait_for(lambda: len(tabs()) == baseline)
    finally:
        server.release_slow.set()


def main():
    scratch_root = Path("/tmp/dala-browser-scratch")
    scratch_root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="url-capture-", dir=scratch_root) as directory:
        scratch = Path(directory)
        for name, launch in (("chromium", chromium_browser), ("firefox", firefox_browser)):
            assert shutil.disk_usage("/home").free >= 2 * 1024**3, "Less than 2 GiB free on /home"
            with ThreadingHTTPServer(("127.0.0.1", 0), CaptureFixture) as server:
                server.library = (BUILD / "site/lib/dala.js").read_bytes()
                server.requests = Counter()
                server.denied_connections = []
                server.request_lock = threading.Lock()
                server.slow_started = threading.Event()
                server.slow_cancelled = threading.Event()
                server.release_slow = threading.Event()
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    reader = f"http://127.0.0.1:{server.server_port}"
                    extension = prepare_extension(name, scratch, reader)
                    with launch(extension, scratch, server.server_port) as browser:
                        exercise(browser, reader, server)
                    print(f"{name}: extension URL capture, approval, privacy, pictures, blocked page, and cancellation passed")
                finally:
                    server.release_slow.set()
                    server.shutdown()


if __name__ == "__main__":
    main()
