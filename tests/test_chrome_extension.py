from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.request import urlopen

import pytest


@pytest.fixture
def ping_server():
    try:
        with urlopen("http://127.0.0.1:8000/ping", timeout=1) as resp:
            if resp.status == 200:
                yield
                return
    except Exception:
        pass

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/ping":
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"status":"ok"}')
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, format, *args):
            return

    server = ThreadingHTTPServer(("127.0.0.1", 8000), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield
    finally:
        server.shutdown()
        thread.join(timeout=5)


def _extension_path() -> str:
    return str((Path(__file__).resolve().parents[1] / "extension_chrome").resolve())


def test_forum_mode_forces_cookie_backed_extension_enrichment():
    root = Path(__file__).resolve().parents[1]
    chrome_bg = (root / "extension_chrome" / "background.js").read_text()
    firefox_bg = (root / "firefox_extension" / "background.js").read_text()
    chrome_shared = (root / "extension_chrome" / "shared-forum.js").read_text()
    firefox_shared = (root / "firefox_extension" / "shared-forum.js").read_text()

    for source in (chrome_bg, firefox_bg):
        assert "const include_cookies = options.include_cookies || is_forum;" in source
        assert "fetch_assets: sources.some(source => source.is_forum)" in source
        assert "function includeCookiesForSavedOptions(opts)" in source
        assert "return isLocalServerUrl(saved.server_url);" in source
        assert "const include_cookies = includeCookiesForSavedOptions(opts) || is_forum;" in source
        assert "scrapeArticleAssetsFromTab" in source
        assert "article image assets" in source
        assert "collectBrowserContextForDownload" in source
        assert "downloadFromShortcut(tab.url, html, tab.id)" in source
        assert "downloadFromShortcut(target, message.html || null, tabId || lastShortcutTabId)" in source
        assert "const shouldScrapeArticleAssets = !!tabId && !is_forum;" in source
        assert "downloadSingleFromContext(target.url, tabIdForAssets)" in source
        assert "fetch_assets: is_forum" in source
        assert 'browser_executable: (savedOpts.browser_executable || "").trim() || null' in source
        assert "Forum mode enabled: using browser cookies automatically." in source
        assert "Forum auto-detected for" in source
        assert "svg[data-inject-url]" in source
        assert "data-inject-url" in source
        assert 'url.includes(".svg")' not in source

    assert "shared-forum.js" in chrome_bg
    assert "shared-forum.js" in (root / "firefox_extension" / "manifest.json").read_text()
    for source in (chrome_shared, firefox_shared):
        assert "function isLikelyForumUrl(url)" in source
        assert "function isLikelyForumHtml(html)" in source


def test_popup_exposes_simplified_image_and_pdf_translation_controls():
    root = Path(__file__).resolve().parents[1]
    for popup_path in (root / "extension_chrome" / "popup.html", root / "firefox_extension" / "popup.html"):
        source = popup_path.read_text()
        assert '<option value="compact">Compact</option>' in source
        assert '<option value="balanced">Balanced</option>' in source
        assert '<option value="full">Full</option>' in source
        assert '<option value="kobo_clara">E-reader</option>' in source
        assert "Kobo Clara" not in source
        assert '<option value="baseline">' not in source
        assert '<option value="optimized">' not in source
        assert 'id="image-settings"' in source
        assert "No images" in source
        assert "Text Only" not in source
        assert 'id="btn-retry-failed"' not in source
        assert 'id="opt-date-sort-desc"' in source
        assert 'id="opt-hncomments"' in source

    for popup_js_path in (root / "extension_chrome" / "popup.js", root / "firefox_extension" / "popup.js"):
        source = popup_js_path.read_text()
        assert "hn_comments: document.getElementById('opt-hncomments')?.checked || false" in source
        assert "res.savedOptions.hn_comments" in source
        assert 'if (preset === "baseline") return "balanced";' in source
        assert 'if (preset === "optimized") return "compact";' in source
        assert "imagePreset.disabled = noImages" in source
        assert "grayscale.disabled = noImages" in source
        assert "thumbnails.disabled = noImages" in source
        assert 'date_sort: document.getElementById(\'opt-date-sort-desc\')?.checked ? "desc" : "asc"' in source
        assert "footnoteOption.hidden = isPdf" in source
        assert 'display.value = "underneath";' in source


def test_android_extension_avoids_blob_tab_download_fallbacks():
    root = Path(__file__).resolve().parents[1]

    for bg_path in (root / "extension_chrome" / "background.js", root / "firefox_extension" / "background.js"):
        source = bg_path.read_text()
        assert 'const canDownload = !isAndroid && browser.downloads && typeof browser.downloads.download === "function";' in source
        assert "Some Android builds acknowledge downloads but fail silently" not in source
        assert "await openOutputInTab(blob, filename);\n        } else if (isAndroid)" not in source
        assert "Android browser download is unavailable and the server did not save the output." in source

    for popup_path in (root / "extension_chrome" / "popup.js", root / "firefox_extension" / "popup.js"):
        source = popup_path.read_text()
        assert 'const url = browser.runtime.getURL("options.html");' in source
        assert "await browser.tabs.create({ url });" in source
        assert "Opening options tab failed; trying runtime options page" in source


def test_extension_payload_preserves_hn_comments_option():
    root = Path(__file__).resolve().parents[1]

    for bg_path in (root / "extension_chrome" / "background.js", root / "firefox_extension" / "background.js"):
        source = bg_path.read_text()
        assert "hn_comments: !!savedOpts.hn_comments" in source
        assert "hn_comments: options.hn_comments" in source
        assert "hn_comments: !!opts.hn_comments" in source


def test_extensions_send_the_saved_youtube_timestamps_option():
    root = Path(__file__).resolve().parents[1]
    for name in ("extension_chrome", "firefox_extension"):
        extension = root / name
        assert 'id="yt-timestamps"' in (extension / "options.html").read_text()
        assert "youtube_timestamps: ytTimestampsBox.checked" in (extension / "options.js").read_text()
        background = (extension / "background.js").read_text()
        assert "youtube_timestamps: !!savedOpts.youtube_timestamps" in background
        assert "youtube_timestamps: options.youtube_timestamps" in background
        assert background.count("youtube_timestamps: !!opts.youtube_timestamps") == 2


def _skip_if_playwright_unavailable(exc: Exception):
    message = str(exc)
    if "playwright" in message.lower() or "executable doesn't exist" in message.lower():
        pytest.skip(message)
    raise exc


@pytest.mark.asyncio
async def test_current_chrome_extension_popup_loads_and_updates_queue(tmp_path, ping_server):
    try:
        from playwright.async_api import async_playwright
    except ImportError as exc:
        pytest.skip(f"Playwright is not installed: {exc}")

    extension_path = _extension_path()
    user_data_dir = str(tmp_path / "profile")
    args = [
        f"--disable-extensions-except={extension_path}",
        f"--load-extension={extension_path}",
    ]

    try:
        async with async_playwright() as p:
            try:
                context = await p.chromium.launch_persistent_context(
                    user_data_dir,
                    executable_path="/usr/bin/chromium",
                    headless=True,
                    args=args,
                )
            except Exception as exc:
                _skip_if_playwright_unavailable(exc)

            try:
                workers = context.service_workers
                service_worker = workers[0] if workers else await context.wait_for_event("serviceworker")
                extension_id = service_worker.url.split("/")[2]

                assert await service_worker.evaluate("ensureContextMenus()") is True
                assert await service_worker.evaluate("ensureContextMenus()") is True
                # Native updates reject if registration silently failed or an ID is missing.
                await service_worker.evaluate("""async () => {
                    for (const id of ['add-to-queue', 'add-selected-to-queue', 'download-page']) {
                        await menusApi.update(id, {enabled: true});
                    }
                }""")

                options_page = await context.new_page()
                await options_page.route("**/helper/translation/status", lambda route: route.fulfill(status=503))
                await options_page.goto(f"chrome-extension://{extension_id}/options.html")
                await options_page.wait_for_function("document.querySelector('#opt-server-url').value.length > 0")
                assert not await options_page.locator("#yt-timestamps").is_checked()
                await options_page.check("#yt-timestamps")
                await options_page.wait_for_function("""async () =>
                    (await browser.storage.local.get('savedOptions')).savedOptions?.youtube_timestamps === true
                """)
                payload = await service_worker.evaluate("""async () => {
                    const {savedOptions} = await browser.storage.local.get('savedOptions');
                    await browser.storage.local.set({savedOptions: {...savedOptions, forum: true}});
                    try {
                        return await preparePayloadFromBackground(
                            ['https://www.youtube.com/shorts/abc123'], '', false);
                    } finally {
                        await browser.storage.local.set({savedOptions});
                    }
                }""")
                assert payload["youtube_timestamps"]
                assert not payload["sources"][0]["is_forum"]
                assert not payload["fetch_assets"]
                await options_page.select_option("#llm-provider", "openai")
                await options_page.select_option("#llm-model-preset", "gpt-6.2-sol")
                await options_page.wait_for_function("""async () =>
                    (await browser.storage.local.get('savedOptions')).savedOptions?.llm_model === 'gpt-6.2-sol'
                """)
                await options_page.select_option("#llm-model-preset", "__custom__")
                await options_page.fill("#llm-model", "gpt-6-luna")
                await options_page.dispatch_event("#llm-model", "change")
                await options_page.wait_for_function("""async () =>
                    (await browser.storage.local.get('savedOptions')).savedOptions?.llm_model === 'gpt-6-luna'
                """)
                await options_page.close()

                page = await context.new_page()
                await page.goto("http://example.com/test-article")
                await page.goto(f"chrome-extension://{extension_id}/popup.html")

                await page.wait_for_selector("#server-status.online")
                assert "Server Online" in (await page.locator("#server-status").get_attribute("title"))
                await page.wait_for_selector("#btn-download-single")
                original_viewport = page.viewport_size
                await page.set_viewport_size({"width": 360, "height": 230})
                assert await page.locator("html").evaluate("el => getComputedStyle(el).overscrollBehaviorY") == "none"
                await page.mouse.move(170, 115)
                await page.mouse.wheel(0, 5000)
                await page.wait_for_function("""() => {
                    const root = document.scrollingElement;
                    return root.scrollTop > 0 && root.scrollHeight - root.clientHeight - root.scrollTop < 1;
                }""")
                assert abs(await page.locator("#status-bar").evaluate("el => el.getBoundingClientRect().bottom - innerHeight")) < 1
                await page.mouse.wheel(0, -5000)
                await page.wait_for_function("() => window.scrollY === 0")
                await page.set_viewport_size(original_viewport)
                assert await page.locator("#btn-debug-capture, #debug-capture-status").count() == 0
                assert await page.locator("#pdf-options").evaluate("el => el.classList.contains('hidden')")
                await page.select_option("#opt-output-format", "pdf")
                assert not await page.locator("#pdf-options").evaluate("el => el.classList.contains('hidden')")
                await page.select_option("#opt-pdf-page-size", "kobo_clara")
                await page.select_option("#opt-image-preset", "compact")
                assert await page.locator("#opt-image-color").count() == 0
                assert await page.locator("#opt-hncomments").count() == 1
                await page.check("#opt-hncomments")
                await page.click("#opt-grayscale")
                await page.click("#opt-noimages")
                assert await page.locator("#opt-image-preset").is_disabled()
                assert await page.locator("#opt-grayscale").is_disabled()
                assert await page.locator("#opt-thumbnails").is_disabled()
                assert not await page.locator("#date-options").evaluate("el => el.open")
                assert not await page.locator("#forum-options").evaluate("el => el.open")
                assert not await page.locator("#translation-options").evaluate("el => el.open")
                assert not await page.locator("#translation-indicator").is_visible()
                await page.click("#date-options summary")
                await page.click("#forum-options summary")
                await page.click("#translation-options summary")
                assert await page.locator("#date-options").evaluate("el => el.open")
                assert await page.locator("#forum-options").evaluate("el => el.open")
                assert await page.locator("#translation-options").evaluate("el => el.open")
                await page.check("#opt-translate")
                assert await page.locator("#translation-indicator").is_visible()
                await page.fill("#opt-translation-target", "es")
                assert await page.locator("#translation-indicator").text_content() == "Translation on · Spanish"
                await page.uncheck("#opt-translate")
                assert not await page.locator("#translation-indicator").is_visible()
                await page.check("#opt-translate")
                assert await page.locator("#translation-language-list option").count() >= 80
                assert await page.locator("#translation-language-list option[value='pt-BR']").count() == 1
                assert await page.locator("#translation-language-list option[value='zh-TW']").count() == 1
                await page.select_option("#opt-translation-provider", "google")
                await page.select_option("#opt-translation-display", "side_by_side")
                assert await page.locator("#opt-translation-display option[value='replace']").count() == 1
                assert await page.locator("#opt-cookies").is_checked()
                await page.check("#opt-forum")
                assert await page.locator("#opt-cookies").is_checked()
                await page.click("#opt-cookies")
                assert await page.locator("#opt-cookies").is_checked()
                await page.uncheck("#opt-forum")
                await page.uncheck("#opt-cookies")
                assert await page.locator("#opt-start-date").get_attribute("type") == "text"
                assert await page.locator("#opt-start-date-picker").get_attribute("type") == "date"
                await page.fill("#opt-start-date", "20260623")
                assert await page.locator("#opt-start-date").input_value() == "2026-06-23"
                await page.click("#opt-start-date-btn")
                await page.wait_for_selector('.date-popover[data-target="opt-start-date"]')
                today_value = await page.evaluate("""
                    () => {
                        const now = new Date();
                        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                    }
                """)
                assert await page.locator(".date-popover-year-btn").count() == 2
                assert await page.locator(".date-popover-today").inner_text() == f"Today: {today_value}"
                expected_today_cells = 1 if today_value.startswith("2026-06-") else 0
                assert await page.locator(f'.date-popover-day.today[data-date="{today_value}"]').count() == expected_today_cells
                await page.locator(".date-popover-year-btn").nth(1).click()
                await page.wait_for_function("""
                    () => document.querySelector('.date-popover-title')?.textContent.includes('2027')
                """)
                await page.locator(".date-popover-year-btn").nth(0).click()
                await page.wait_for_function("""
                    () => document.querySelector('.date-popover-title')?.textContent.includes('2026')
                """)
                assert await page.locator('.date-popover-day[data-date="2026-06-23"]').count() == 1
                await page.click('.date-popover-day[data-date="2026-06-23"]')
                assert await page.locator("#opt-start-date").input_value() == "2026-06-23"
                await page.fill("#opt-start-date", "2025-08")
                await page.check("#opt-date-sort-desc")
                await page.evaluate("""
                    const picker = document.querySelector('#opt-end-date-picker');
                    picker.value = '2025-08-31';
                    picker.dispatchEvent(new Event('change', { bubbles: true }));
                """)
                await page.click("#opt-clear-dates")
                cleared_options = await page.evaluate("browser.storage.local.get('savedOptions')")
                assert cleared_options["savedOptions"]["start_date"] == ""
                assert cleared_options["savedOptions"]["end_date"] == ""
                await page.evaluate("""
                    const picker = document.querySelector('#opt-end-date-picker');
                    picker.value = '2025-08-31';
                    picker.dispatchEvent(new Event('change', { bubbles: true }));
                """)
                await page.fill("#opt-start-date", "20260623")
                assert await page.locator("#opt-start-date").input_value() == "2026-06-23"
                assert await page.locator("#opt-end-date").input_value() == ""
                invalid_range_options = await page.evaluate("browser.storage.local.get('savedOptions')")
                assert invalid_range_options["savedOptions"]["start_date"] == "2026-06-23"
                assert invalid_range_options["savedOptions"]["end_date"] == ""
                await page.fill("#opt-start-date", "2025-08")
                await page.evaluate("""
                    const picker = document.querySelector('#opt-end-date-picker');
                    picker.value = '2025-08-31';
                    picker.dispatchEvent(new Event('change', { bubbles: true }));
                """)
                assert not await page.locator("#opt-open-challenge-user-browser").is_checked()
                await page.check("#opt-open-challenge-user-browser")
                assert await page.locator("#opt-date-fallback").count() == 0
                assert await page.locator("#opt-include-undated").count() == 0

                options_page = await context.new_page()
                await options_page.goto(f"chrome-extension://{extension_id}/options.html")
                await options_page.wait_for_selector("#opt-browser-fallback")
                assert await options_page.locator("#opt-browser-fallback").is_checked()
                assert await options_page.locator("#opt-open-challenge-user-browser").is_checked()
                assert await options_page.locator("#init-browser-profile").count() == 1
                await options_page.click("#check-browser-fallback")
                await options_page.wait_for_function("""
                    () => document.querySelector('#server-diagnostics')?.textContent.includes('Server:')
                """)
                await options_page.fill("#opt-server-url", "192.168.1.10:8000/")
                await options_page.dispatch_event("#opt-server-url", "change")
                await options_page.fill("#opt-browser-extension-path", "/tmp/bpc")
                await options_page.dispatch_event("#opt-browser-extension-path", "change")
                await options_page.fill("#opt-browser-profile-dir", "/tmp/dala-chromium-profile")
                await options_page.dispatch_event("#opt-browser-profile-dir", "change")
                await options_page.fill("#opt-browser-executable", "/usr/bin/google-chrome")
                await options_page.dispatch_event("#opt-browser-executable", "change")
                await options_page.check("#opt-open-challenge-user-browser")

                saved_options = await page.evaluate("browser.storage.local.get('savedOptions')")
                assert saved_options["savedOptions"]["output_format"] == "pdf"
                assert saved_options["savedOptions"]["pdf_page_size"] == "kobo_clara"
                assert saved_options["savedOptions"]["pdf_preset"] == "ereader"
                assert saved_options["savedOptions"]["image_preset"] == "compact"
                assert saved_options["savedOptions"]["image_color"] == "grayscale"
                assert saved_options["savedOptions"]["no_images"] is True
                assert saved_options["savedOptions"]["start_date"] == "2025-08"
                assert saved_options["savedOptions"]["end_date"] == "2025-08-31"
                assert saved_options["savedOptions"]["date_sort"] == "desc"
                assert saved_options["savedOptions"]["date_fallback"] == "auto"
                assert saved_options["savedOptions"]["include_undated"] is False
                assert saved_options["savedOptions"]["browser_challenge_action"] == "user_browser"
                assert saved_options["savedOptions"]["server_url"] == "http://192.168.1.10:8000"
                assert saved_options["savedOptions"]["browser_fallback"] is True
                assert saved_options["savedOptions"]["browser_challenge_action"] == "user_browser"
                assert saved_options["savedOptions"]["browser_extension_path"] == "/tmp/bpc"
                assert saved_options["savedOptions"]["browser_profile_dir"] == "/tmp/dala-chromium-profile"
                assert saved_options["savedOptions"]["browser_executable"] == "/usr/bin/google-chrome"

                await page.click("#tab-queue")
                assert await page.locator("#btn-retry-failed").count() == 0
                assert await page.locator("#date-options").evaluate("el => el.classList.contains('hidden')")
                assert await page.locator("#forum-options").evaluate("el => el.classList.contains('hidden')")

                await page.locator('.queue-editor-panel summary').click()
                await page.fill("#queue-editor", "https://example.com/a\nhttps://example.com/a\nnot-a-url\nhttps://example.com/b")
                await page.wait_for_timeout(500)

                queue = await page.evaluate("browser.storage.local.get('urlQueue')")
                assert [item["url"] for item in queue["urlQueue"]] == ["https://example.com/a", "https://example.com/b"]
                assert all(item["saved_at"] for item in queue["urlQueue"])
                assert await page.locator("#queue-count").inner_text() == "(2)"
                retained = queue['urlQueue'][1]
                await page.evaluate("currentTab = {url: 'https://example.com/titled', title: 'A compact saved article title'}")
                await page.click('#btn-add-tab')
                await page.wait_for_function("document.querySelectorAll('.queue-item').length === 3")
                assert await page.locator('.queue-item-title').last.inner_text() == 'A compact saved article title'
                stored = await page.evaluate("browser.storage.local.get('urlQueue')")
                assert stored['urlQueue'][-1]['title'] == 'A compact saved article title'
                before_selection = await page.evaluate("browser.storage.local.get('savedOptions')")
                await page.check('#queue-select-all')
                await page.locator('.queue-item input').nth(1).uncheck()
                assert await page.locator('#queue-select-all').evaluate('el => el.indeterminate')
                await page.click('#btn-delete-selected')
                await page.wait_for_function("document.querySelectorAll('.queue-item').length === 1")
                assert (await page.evaluate("browser.storage.local.get('urlQueue')"))['urlQueue'] == [retained]
                assert await page.evaluate("browser.storage.local.get('savedOptions')") == before_selection
                normalized = await service_worker.evaluate("normalizeQueueEntry({url: 'https://example.com/title', title: ' A   saved title ', saved_at: '2026-11-16T12:00:00Z'})")
                assert normalized['title'] == 'A saved title'
                assert normalized['saved_at'] == '2026-11-16T12:00:00Z'
                await page.evaluate("browser.runtime.sendMessage = async message => { window.queueSubmission = message; }")
                await page.click('#btn-download-bundle')
                await page.wait_for_function('window.queueSubmission?.action === "init_download"')
                assert (await page.evaluate('window.queueSubmission'))['urls'] == [retained]
            finally:
                await context.close()
    except Exception as exc:
        _skip_if_playwright_unavailable(exc)


def test_extensions_fetch_reddit_json_in_browser_before_opening_a_tab():
    root = Path(_extension_path()).parent
    for folder in ("extension_chrome", "firefox_extension"):
        source = (root / folder / "background.js").read_text(encoding="utf-8")
        assert 'pending.capture_kind === "reddit" && !state.jsonTried' in source
        assert 'credentials: "include"' in source
        assert '"old.reddit.com"' in source


@pytest.mark.parametrize("directory", ["extension_chrome", "firefox_extension"])
def test_queue_uses_listed_headline_instead_of_comment_count_link_text(directory):
    import shutil
    import subprocess

    node = shutil.which("node")
    if not node:
        pytest.skip("Node is required for extension helper tests")
    root = Path(__file__).resolve().parents[1]
    subprocess.run([node, str(root / "tests/queue_link_title_extension.cjs"), directory], cwd=root, check=True, timeout=10)
    source = (root / directory / "background.js").read_text(encoding="utf-8")
    assert "addToQueue(target.url, await resolveContextLinkTitle(tab, target))" in source
