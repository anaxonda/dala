"""Download EPUBs through the browser engine's live user entry points."""

import os
from pathlib import Path
from shutil import copyfile
from time import monotonic
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

from playwright.sync_api import BrowserContext, Download, Page, Route, Worker, sync_playwright

SITE = "https://anaxonda.github.io/dala/index.html"
EXTENSION = Path(os.environ.get("DALA_PARITY_EXTENSION", Path(__file__).resolve().parents[1] / "web/build/extension-chromium"))
SERVER = "http://127.0.0.1:9"
OPTIONS = {"default", "no-comments", "comments-only", "no-images", "grayscale", "translated"}


class ChromiumDownloads:
    """Observe browser downloads saved by an extension without a visible app tab."""

    def __init__(self, worker: Worker, page: Page, directory: Path):
        self.worker = worker
        self.directory = directory.resolve()
        self.directory.mkdir(parents=True, exist_ok=True)
        self.session = page.context.new_cdp_session(page)
        self.session.send("Browser.setDownloadBehavior", {
            "behavior": "allow", "downloadPath": str(self.directory), "eventsEnabled": True
        })

    def items(self):
        return self.worker.evaluate("chrome.downloads.search({})")

    def ids(self):
        return {item["id"] for item in self.items()}

    def completed(self, before):
        for item in self.items():
            if item["id"] in before:
                continue
            if item["state"] == "interrupted":
                raise RuntimeError(f"Chromium interrupted the extension download ({item.get('error', 'unknown')}).")
            path = Path(item["filename"])
            if item["state"] == "complete" and path.parent == self.directory and path.is_file():
                return path
        return None


def verify_epub(path: Path):
    with ZipFile(path) as epub:
        if epub.read("mimetype") != b"application/epub+zip" or epub.testzip() is not None:
            raise ValueError("The browser downloaded an invalid EPUB")


class Browser:
    def __init__(self, path: str, profile: Path):
        if path not in {"extension", "bookmarklet", "paste"}:
            raise ValueError(f"Unknown browser path {path!r}")
        self.path = path
        self.profile = profile
        self.context: BrowserContext
        self._playwright = sync_playwright()
        self._paid_requests = False

    def __enter__(self):
        args = [
            "--host-resolver-rules=MAP translate.google* ~NOTFOUND,"
            "MAP translate-pa.googleapis.com ~NOTFOUND"
        ]
        if self.path == "extension":
            if not (EXTENSION / "manifest.json").is_file():
                raise FileNotFoundError(f"Build the Chromium extension in {EXTENSION}")
            args.extend([f"--disable-extensions-except={EXTENSION}", f"--load-extension={EXTENSION}"])
        playwright = self._playwright.start()
        try:
            self.context = playwright.chromium.launch_persistent_context(
                self.profile,
                executable_path=os.getenv("CHROMIUM_BIN", "/usr/bin/chromium"),
                headless=True,
                env={k:v for k,v in os.environ.items() if k != "OPENROUTER_API_KEY"},
                accept_downloads=True,
                args=args,
            )
            self.context.route("**/*", self._route)
            if self.path == "extension":
                self.context.add_init_script(
                    """if (location.protocol === 'chrome-extension:' &&
                           location.pathname === '/app/index.html') {
                        localStorage.setItem('dala:persist', 'false');
                    }"""
                )
            if os.getenv("DALA_PAID_LEDGER"):
                from file_budget import install_routes

                install_routes(self.context)
        except Exception:
            self._playwright.__exit__(None, None, None)
            raise
        return self

    def __exit__(self, *exception):
        try:
            self.context.close()
        finally:
            self._playwright.__exit__(*exception)

    def _route(self, route: Route):
        url = urlsplit(route.request.url)
        host = url.hostname or ""
        if ("translate" in host and "google" in host) or (
            host == "openrouter.ai" and not self._paid_requests
        ):
            route.abort()
        else:
            route.continue_()

    @staticmethod
    def _navigate(page: Page, url: str):
        page.goto(url, wait_until="domcontentloaded", timeout=25000)

    @staticmethod
    def _is_extension_worker(worker):
        return worker.url.startswith("chrome-extension://") and worker.url.endswith("/worker.js")

    def _web_app(self, url: str, option: str, key: str) -> Page:
        app = self.context.new_page()
        self._navigate(app, SITE)
        bookmark = app.locator("#bookmark[href]")
        bookmark.wait_for(state="attached")
        if app.locator("#queue li").count():
            app.locator("#clear-queue").click()
            app.locator("#queue li").first.wait_for(state="detached")
        app.locator("#settings > summary").click()
        if self.path == "paste":
            app.locator("#persist").uncheck()
        app.locator("#images").select_option("none" if option == "no-images" else "balanced")
        app.locator("#grayscale").set_checked(option == "grayscale")
        app.locator("#comments").select_option(
            {"no-comments": "none", "comments-only": "only"}.get(option, "all")
        )
        if key:
            app.locator("#translation-options summary").click()
            app.locator("#translation").select_option("llm")
            app.locator("#llm-provider").select_option(label="OpenRouter")
            app.locator("#model").fill(os.environ["DALA_PARITY_MODEL"])
            app.locator("#language").fill("es")
            app.locator("#key").evaluate("(field, value) => { field.value = value }", key)
        if self.path == "bookmarklet":
            code = bookmark.get_attribute("href")
            if not code or not code.startswith("javascript:"):
                raise ValueError("The live site did not provide a bookmarklet")
            article = self.context.new_page()
            self._navigate(article, url)
            if "reddit.com/" in url:
                article.wait_for_timeout(1500)
            # Execute the installed bookmark as browser chrome would, preserving the
            # publisher's CSP for its script loader and every subsequent request.
            article.evaluate(unquote(code.removeprefix("javascript:")))
            deadline = monotonic() + 70
            while not app.locator("#queue li").count():
                for receiver in self.context.pages:
                    if receiver.url.startswith(SITE + "?receive=") and not receiver.is_closed():
                        if receiver.evaluate("!window.opener"):
                            raise RuntimeError("Publisher isolated the bookmark window (no opener)")
                if monotonic() > deadline:
                    raise TimeoutError("Timed out waiting for the bookmarklet")
                app.wait_for_timeout(300)
            if app.locator("#queue li").count() != 1:
                raise RuntimeError("The live bookmarklet queue contains unexpected pages")
        else:
            app.locator("#links").fill(url)
        return app

    def _extension_download(self, url: str, option: str, key: str) -> Page | Path:
        worker = next(filter(self._is_extension_worker, self.context.service_workers), None)
        if worker is None:
            worker = self.context.wait_for_event("serviceworker", predicate=self._is_extension_worker)
        app_url = worker.evaluate("chrome.runtime.getURL('app/index.html')")
        settings = {
            "server_url": SERVER,
            "image_preset": "balanced",
            "image_color": "grayscale" if option == "grayscale" else "color",
            "no_comments": option == "no-comments",
            "no_article": option == "comments-only",
            "no_images": option == "no-images",
            "translation_enabled": bool(key),
            "translation_provider": "llm",
            "translation_target_lang": "es" if key else "",
            "translation_cache": False,
        }
        if key:
            settings.update(llm_provider="OpenRouter", llm_model=os.environ["DALA_PARITY_MODEL"], llm_api_key=key)
        worker.evaluate("settings => chrome.storage.local.set({savedOptions:settings})", settings)

        article = self.context.new_page()
        self._navigate(article, url)
        tab = worker.evaluate(
            "async url => (await chrome.tabs.query({})).find(tab => tab.url === url)",
            article.url,
        )
        if not tab:
            raise RuntimeError("The extension could not find the publisher tab")
        popup = self.context.new_page()
        self._navigate(popup, worker.evaluate("chrome.runtime.getURL('popup.html')"))
        popup.locator("#server-status.offline").wait_for()
        popup.wait_for_function("typeof currentTab !== 'undefined' && currentTab !== null")
        # The toolbar popup has no tab ID. A headless popup opened as a regular
        # tab instead needs the real article tab as its current-tab input.
        popup.evaluate("tab => { currentTab = tab; }", tab)
        popup.locator("#single-title").fill(tab.get("title", ""))
        offscreen = worker.evaluate("Boolean(chrome.offscreen)")
        downloads = ChromiumDownloads(worker, article, self.profile / "downloads") if offscreen else None
        before = downloads.ids() if downloads else set()
        popup.locator("#btn-download-single").click()
        deadline = monotonic() + (180 if offscreen else 35)
        while monotonic() < deadline:
            for page in self.context.pages:
                if page.url.split("?", 1)[0] == app_url:
                    return page
            if downloads:
                if path := downloads.completed(before):
                    return path
            article.wait_for_timeout(100)
        raise RuntimeError("The extension did not finish its browser download")

    def download(self, url: str, option: str, out: Path) -> None:
        if option not in OPTIONS:
            raise ValueError(f"Unknown browser option {option!r}")
        key = os.getenv("OPENROUTER_API_KEY", "").strip() if option == "translated" else ""
        if option == "translated" and not key:
            raise ValueError("OPENROUTER_API_KEY is required for translated downloads")
        if key and not os.getenv("DALA_PAID_LEDGER"):
            raise RuntimeError("Use parity_files.py to enable the paid case")
        self._paid_requests = bool(key)
        downloads: list[Download] = []

        def watch(page: Page):
            page.on("download", lambda download: downloads.append(download))

        self.context.on("page", watch)
        try:
            if self.path == "extension":
                converted = self._extension_download(url, option, key)
                if isinstance(converted, Path):
                    try:
                        verify_epub(converted)
                        copyfile(converted, out)
                    finally:
                        converted.unlink(missing_ok=True)
                    return
                app = converted
            else:
                app = self._web_app(url, option, key)
                app.locator("#download").click()
            app.wait_for_function(
                """() => {
                    const status = document.querySelector('#status')
                    const queue = document.querySelector('#queue')
                    return status?.textContent && queue && !queue.hasAttribute('aria-busy')
                        && !new URLSearchParams(location.search).has('capture')
                }""",
                timeout=180000,
            )
            status = app.locator("#status").inner_text()
            if not status.startswith("EPUB ready."):
                raise RuntimeError(status)
            download = next((event for event in downloads if event.page == app), None)
            if download is None:
                download = app.wait_for_event("download", timeout=5000)
            verify_epub(download.path())
            download.save_as(out)
            download.delete()
            if self.path == "bookmarklet":
                app.locator("#clear-queue").click()
                app.locator("#queue li").first.wait_for(state="detached")
                books = app.locator("#books li")
                previous_count = books.count()
                books.first.get_by_role("button", name="Remove", exact=True).click()
                app.wait_for_function(
                    "count => document.querySelectorAll('#books li').length < count",
                    arg=previous_count,
                )
        except Exception as error:
            if key:
                raise RuntimeError(str(error).replace(key, "[redacted]")) from None
            raise
        finally:
            self._paid_requests = False
            self.context.remove_listener("page", watch)
            for page in self.context.pages:
                page.close()
            if key and self.path == "extension":
                worker = next(filter(self._is_extension_worker, self.context.service_workers), None)
                if worker:
                    worker.evaluate("chrome.storage.local.remove('savedOptions')")
